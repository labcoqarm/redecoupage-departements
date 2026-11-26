# Prépare les données de la carte : géométrie simplifiée des communes et graphe de voisinage pour le navigateur
import json
import math
import os
import subprocess

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import LineString

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRUT = os.path.join(RACINE, "brut")
SORTIE = os.path.join(RACINE, "docs", "donnees")
ADE = os.path.join(BRUT, "ade.gpkg")
DECOUPAGE = os.path.join(RACINE, "node_modules", "@etalab", "decoupage-administratif", "data")
MAPSHAPER = os.path.join(RACINE, "node_modules", ".bin", "mapshaper")
os.makedirs(SORTIE, exist_ok=True)

# Surface du bassin versant (km², à l'embouchure) des cours d'eau présents dans Natural Earth
BASSINS = {
    "Loire": 117000,
    "Rhône": 97800,
    "Rhne": 97800,
    "Rhin": 185000,
    "Rhein": 185000,
    "Rhine": 185000,
    "Seine": 79000,
    "Garonne": 56000,
    "Dordogne": 24000,
    "Saône": 30000,
    "Sane": 30000,
    "Mosel": 28300,
    "Maas": 36000,
    "Allier": 14300,
    "Cher": 13900,
    "Vienne": 21100,
    "Creuse": 9600,
    "Lot": 11500,
    "Tarn": 15700,
    "Aveyron": 5300,
    "Ariège": 4100,
    "Adour": 16900,
    "Le gave de Pau": 2600,
    "Charente": 10000,
    "Durance": 14200,
    "Marne": 12900,
    "Yonne": 10900,
    "Aube": 4700,
    "Somme": 6550,
    "Sarthe": 7900,
    "Mayenne": 5800,
    "Vilaine": 10500,
    "Eure": 6000,
    "Doubs": 7500,
    "Aude": 5300,
    "Sarre": 7400,
    "Ill": 4700,
    "Schelde": 6000,
    "Arc": 1900,
    "Hers-Vif": 1500,
    "Aire": 1000,
}
BASSIN_DEFAUT = 500
# Cas particuliers cités dans la discussion d'origine (codes INSEE)
CAS = {
    "chalon": "71076",
    "brest": "29019",
    "reims": "51454",
    "chalons": "51108",
    "bayonne": "64102",
    "le_havre": "76351",
    "saint_malo": "35288",
    "sarrebourg": "57630",
}
# Préfectures ajoutées à la main à la liste des métropoles : Annecy, Besançon, Amiens, Caen, Angers, Perpignan, Limoges, Le Mans, Avignon, Nîmes
METRO_AJOUTS = ["74", "25", "80", "14", "49", "66", "87", "72", "84", "30"]


def lire(couche):
    return gpd.read_file(ADE, layer=couche)


# ---------------------------------------------------------------------------
# Communes, chefs-lieux, populations
# ---------------------------------------------------------------------------
com = lire("commune").sort_values("code_insee").reset_index(drop=True)
com["idx"] = np.arange(len(com))
idx = dict(zip(com["code_insee"], com["idx"]))
chef = lire("chef_lieu_de_commune")
chef = chef[chef["code_insee_de_la_commune"].isin(idx)].drop_duplicates("code_insee_de_la_commune")
pts = dict(zip(chef["code_insee_de_la_commune"], chef.geometry))
pos = np.array([[pts[c].x, pts[c].y] if c in pts else [g.representative_point().x, g.representative_point().y] for c, g in zip(com["code_insee"], com.geometry)])
surface = com.geometry.area.values / 1e6
print(f"{len(com)} communes, {len(pts)} chefs-lieux")

# ---------------------------------------------------------------------------
# Relief : altitudes min et max par commune (fichier villes_france, codes d'avant les fusions)
# ---------------------------------------------------------------------------
villes = pd.read_csv(os.path.join(BRUT, "villes.csv"), header=None, dtype=str)
villes = pd.DataFrame({"code": villes[10], "zmin": pd.to_numeric(villes[25], errors="coerce"), "zmax": pd.to_numeric(villes[26], errors="coerce")})
# Une commune fusionnée récupère les altitudes de ses anciennes communes
anciennes = json.load(open(os.path.join(DECOUPAGE, "communes.json"), encoding="utf-8"))
vers = {c["code"]: c.get("chefLieu", c["code"]) for c in anciennes if c["type"] in ("commune-deleguee", "commune-associee")}
villes["code"] = villes["code"].map(lambda c: vers.get(c, c))
relief = villes.groupby("code").agg(zmin=("zmin", "min"), zmax=("zmax", "max"))
com = com.join(relief, on="code_insee")
print(f"relief connu pour {com['zmax'].notna().sum()} communes")

# ---------------------------------------------------------------------------
# Géométrie simplifiée (topologie conservée) avec mapshaper
# ---------------------------------------------------------------------------
tmp = os.path.join(BRUT, "communes_tmp.geojson")
com[["idx", "geometry"]].to_file(tmp, driver="GeoJSON")
topo = os.path.join(SORTIE, "communes.topo.json")
subprocess.run([MAPSHAPER, tmp, "-simplify", "6%", "keep-shapes", "-o", "format=topojson", "quantization=40000", topo], check=True)
t = json.load(open(topo))
geoms = t["objects"][list(t["objects"])[0]]["geometries"]
print(f"topologie : {len(t['arcs'])} arcs")

# ---------------------------------------------------------------------------
# Voisinage : deux communes sont voisines si elles partagent un arc
# ---------------------------------------------------------------------------
def anneaux(g):
    if g["type"] == "Polygon":
        return g["arcs"]
    if g["type"] == "MultiPolygon":
        return [a for p in g["arcs"] for a in p]
    return []


arc_com = {}
for g in geoms:
    for anneau in anneaux(g):
        for a in anneau:
            arc_com.setdefault(a if a >= 0 else ~a, set()).add(g["properties"]["idx"])
paires = set()
for coms in arc_com.values():
    if len(coms) == 2:
        paires.add(tuple(sorted(coms)))
paires = sorted(paires)
print(f"{len(paires)} paires de communes voisines")

# Îles et morceaux isolés : on les relie à la commune la plus proche du reste (pont ou bac)
n = len(com)
parent = list(range(n))


def racine(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


for a, b in paires:
    parent[racine(a)] = racine(b)
groupes = pd.Series([racine(i) for i in range(n)])
taille = groupes.value_counts()
continent = taille.index[0]
corse = racine(idx["2A004"])
liaisons = []
for g, nb in taille.items():
    if g in (continent, corse):
        continue
    ilot = np.where(groupes.values == g)[0]
    cible = np.where(groupes.values == (corse if com.loc[ilot[0], "code_insee_du_departement"] in ("2A", "2B") else continent))[0]
    d = np.hypot(pos[ilot, None, 0] - pos[None, cible, 0], pos[ilot, None, 1] - pos[None, cible, 1])
    i, j = np.unravel_index(d.argmin(), d.shape)
    liaisons.append((int(ilot[i]), int(cible[j])))
print(f"{len(liaisons)} îles ou morceaux isolés reliés par un pont ou un bac")

# ---------------------------------------------------------------------------
# Franchissement des cours d'eau : pénalité selon la taille du bassin versant
# ---------------------------------------------------------------------------
riv = pd.concat([gpd.read_file(os.path.join(BRUT, "ne_10m_rivers_lake_centerlines.geojson")), gpd.read_file(os.path.join(BRUT, "ne_10m_rivers_europe.geojson"))])
riv = riv.cx[-5.5:9.8, 41.2:51.2].to_crs(2154)
riv["bassin"] = riv["name"].map(BASSINS).fillna(BASSIN_DEFAUT)
riv = riv[riv.intersects(com.union_all().buffer(2000))].reset_index(drop=True)
segments = gpd.GeoDataFrame({"e": range(len(paires) + len(liaisons))}, geometry=[LineString([pos[a], pos[b]]) for a, b in paires + liaisons], crs=2154)
croise = gpd.sjoin(segments, riv[["bassin", "geometry"]], predicate="intersects")
print(f"{croise['e'].nunique()} liaisons coupent un grand cours d'eau")

# Coordonnées des arcs de la topologie, en mètres
sx, sy = t["transform"]["scale"]
ox, oy = t["transform"]["translate"]
arcs_xy = []
for arc in t["arcs"]:
    xy = np.cumsum(np.array(arc, dtype=float), axis=0)
    arcs_xy.append(np.c_[xy[:, 0] * sx + ox, xy[:, 1] * sy + oy])
arcs_de = {}
for k, coms in arc_com.items():
    if len(coms) == 2:
        arcs_de.setdefault(tuple(sorted(coms)), []).append(k)

# La pénalité ne compte que si le cours d'eau suit la limite commune : une commune à cheval sur le fleuve n'est pas coupée
bassin_arete = {}
for e, grp in croise.groupby("e"):
    if e >= len(paires):
        bassin_arete[e] = int(grp["bassin"].max())
        continue
    lignes_bord = [LineString(arcs_xy[k]) for k in arcs_de[paires[e]] if len(arcs_xy[k]) > 1]
    bord = gpd.GeoSeries(lignes_bord).union_all()
    zone = bord.buffer(1500)
    for _, r in grp.sort_values("bassin", ascending=False).iterrows():
        if riv.geometry.loc[r["index_right"]].intersection(zone).length >= 0.25 * bord.length:
            bassin_arete[e] = int(r["bassin"])
            break
print(f"{len(bassin_arete)} liaisons séparées par un grand cours d'eau qui suit la limite")
riv_aff = riv[["name", "bassin", "geometry"]].copy()
riv_aff["geometry"] = riv_aff.geometry.intersection(com.union_all()).simplify(400)
riv_aff = riv_aff[~riv_aff.geometry.is_empty].explode(index_parts=False)
riv_aff = riv_aff[riv_aff.geometry.geom_type == "LineString"]
riv_aff["name"] = riv_aff["name"].replace({"Rhne": "Rhône", "Sane": "Saône"})
lignes = [{"nom": r.name if isinstance(r.name, str) else "", "bassin": int(r.bassin), "xy": [[round(x / 1000, 2), round(y / 1000, 2)] for x, y in r.geometry.coords]} for r in riv_aff.itertuples()]

# ---------------------------------------------------------------------------
# Autoroutes (Natural Earth) : liaisons rapides entre communes traversées successivement
# ---------------------------------------------------------------------------
routes = gpd.read_file(os.path.join(BRUT, "ne_roads.geojson"), bbox=(-5.5, 41.2, 9.8, 51.2))
routes = routes[routes["expressway"] == 1].to_crs(2154).explode(index_parts=False).reset_index(drop=True)
france = com.union_all()
routes = routes[routes.intersects(france)]
autoroutes = {}
traces_autoroutes = []
for ligne in routes.geometry:
    morceaux = gpd.GeoDataFrame({"idx": com["idx"]}, geometry=com.geometry, crs=2154).iloc[com.sindex.query(ligne, predicate="intersects")]
    if len(morceaux) < 2:
        continue
    ordre = sorted((ligne.project(g.intersection(ligne).representative_point()), int(i)) for i, g in zip(morceaux["idx"], morceaux.geometry) if not g.intersection(ligne).is_empty)
    for (d0, i0), (d1, i1) in zip(ordre, ordre[1:]):
        cle = (min(i0, i1), max(i0, i1))
        if i0 != i1 and d1 - d0 > 0:
            autoroutes[cle] = min(autoroutes.get(cle, 1e12), (d1 - d0) / 1000)
    dedans = ligne.intersection(france).simplify(300)
    for part in getattr(dedans, "geoms", [dedans]):
        if part.geom_type == "LineString" and not part.is_empty:
            traces_autoroutes.append([[round(x / 1000, 2), round(y / 1000, 2)] for x, y in part.coords])
print(f"{len(autoroutes)} liaisons autoroutières")

# ---------------------------------------------------------------------------
# Canaux : tracés approchés par les villes qu'ils desservent (étapes reliées par le plus court chemin entre communes)
# ---------------------------------------------------------------------------
CANAUX = {
    "Canal du Midi": [("Toulouse", "31"), ("Villefranche-de-Lauragais", "31"), ("Castelnaudary", "11"), ("Carcassonne", "11"), ("Trèbes", "11"), ("Homps", "11"), ("Capestang", "34"), ("Béziers", "34"), ("Agde", "34")],
    "Canal latéral à la Garonne": [("Toulouse", "31"), ("Grisolles", "82"), ("Montech", "82"), ("Moissac", "82"), ("Valence", "82"), ("Agen", "47"), ("Buzet-sur-Baïse", "47"), ("Damazan", "47"), ("Meilhan-sur-Garonne", "47"), ("Castets et Castillon", "33")],
    "Canal du Rhône à Sète": [("Beaucaire", "30"), ("Saint-Gilles", "30"), ("Aigues-Mortes", "30"), ("Frontignan", "34"), ("Sète", "34")],
    "Canal de Nantes à Brest": [("Nantes", "44"), ("Nort-sur-Erdre", "44"), ("Blain", "44"), ("Redon", "35"), ("Malestroit", "56"), ("Josselin", "56"), ("Rohan", "56"), ("Pontivy", "56"), ("Gouarec", "22"), ("Carhaix-Plouguer", "29"), ("Châteauneuf-du-Faou", "29"), ("Châteaulin", "29")],
    "Canal d'Ille-et-Rance": [("Rennes", "35"), ("Hédé-Bazouges", "35"), ("Tinténiac", "35"), ("Dinan", "22")],
    "Canal de Bourgogne": [("Migennes", "89"), ("Saint-Florentin", "89"), ("Tonnerre", "89"), ("Montbard", "21"), ("Pouilly-en-Auxois", "21"), ("Dijon", "21"), ("Saint-Jean-de-Losne", "21")],
    "Canal du Centre": [("Chalon-sur-Saône", "71"), ("Montceau-les-Mines", "71"), ("Paray-le-Monial", "71"), ("Digoin", "71")],
    "Canal latéral à la Loire": [("Digoin", "71"), ("Decize", "58"), ("Nevers", "58"), ("Marseilles-lès-Aubigny", "18"), ("Saint-Satur", "18"), ("Briare", "45")],
    "Canaux de Briare et du Loing": [("Briare", "45"), ("Rogny-les-Sept-Écluses", "89"), ("Montargis", "45"), ("Nemours", "77"), ("Saint-Mammès", "77")],
    "Canal du Rhône au Rhin": [("Saint-Symphorien-sur-Saône", "21"), ("Dole", "39"), ("Besançon", "25"), ("Baume-les-Dames", "25"), ("Montbéliard", "25"), ("Mulhouse", "68"), ("Strasbourg", "67")],
    "Canal de la Marne au Rhin": [("Vitry-le-François", "51"), ("Bar-le-Duc", "55"), ("Commercy", "55"), ("Toul", "54"), ("Nancy", "54"), ("Dombasle-sur-Meurthe", "54"), ("Réchicourt-le-Château", "57"), ("Saverne", "67"), ("Strasbourg", "67")],
    "Canal entre Champagne et Bourgogne": [("Vitry-le-François", "51"), ("Saint-Dizier", "52"), ("Joinville", "52"), ("Chaumont", "52"), ("Langres", "52"), ("Heuilley-sur-Saône", "21")],
    "Canal des Vosges": [("Neuves-Maisons", "54"), ("Charmes", "88"), ("Épinal", "88"), ("Corre", "70")],
    "Canal de Saint-Quentin": [("Chauny", "02"), ("Saint-Quentin", "02"), ("Cambrai", "59")],
    "Canal du Nord": [("Noyon", "60"), ("Péronne", "80"), ("Arleux", "59")],
    "Canal de la Somme": [("Ham", "80"), ("Péronne", "80"), ("Amiens", "80"), ("Abbeville", "80"), ("Saint-Valery-sur-Somme", "80")],
    "Canal Dunkerque-Escaut": [("Dunkerque", "59"), ("Saint-Omer", "62"), ("Béthune", "62"), ("Douai", "59"), ("Bouchain", "59"), ("Valenciennes", "59")],
    "Canal de l'Aisne à la Marne": [("Berry-au-Bac", "02"), ("Reims", "51"), ("Condé-sur-Marne", "51")],
}
par_nom = {(n, d): int(i) for n, d, i in zip(com["nom_officiel"], com["code_insee_du_departement"], com["idx"])}
voisins = [[] for _ in range(len(com))]
for a, b in paires:
    voisins[a].append(b)
    voisins[b].append(a)


def chemin(a, b):
    # Plus court chemin (distance entre chefs-lieux) entre deux communes du graphe de voisinage
    import heapq
    dist = {a: 0.0}
    prec = {}
    tas = [(0.0, a)]
    while tas:
        d, i = heapq.heappop(tas)
        if i == b:
            break
        if d > dist[i]:
            continue
        for j in voisins[i]:
            nd = d + float(np.hypot(*(pos[i] - pos[j])))
            if nd < dist.get(j, 1e18):
                dist[j] = nd
                prec[j] = i
                heapq.heappush(tas, (nd, j))
    res = [b]
    while res[-1] != a:
        res.append(prec[res[-1]])
    return res[::-1]


canal_aretes = set()
traces_canaux = []
for nom, etapes in CANAUX.items():
    manque = [e for e in etapes if e not in par_nom]
    if manque:
        raise ValueError(f"{nom} : étapes introuvables {manque}")
    suite = [par_nom[e] for e in etapes]
    parcours = [suite[0]]
    for a, b in zip(suite, suite[1:]):
        parcours += chemin(a, b)[1:]
    for a, b in zip(parcours, parcours[1:]):
        canal_aretes.add((min(a, b), max(a, b)))
    traces_canaux.append({"nom": nom, "xy": [[round(pos[i][0] / 1000, 2), round(pos[i][1] / 1000, 2)] for i in parcours]})
print(f"{len(CANAUX)} canaux, {len(canal_aretes)} liaisons le long des canaux")

# ---------------------------------------------------------------------------
# Régions 2016, régions d'avant 2016, provinces de 1789
# ---------------------------------------------------------------------------
ANCIENNES = {
    "Alsace": "67 68",
    "Aquitaine": "24 33 40 47 64",
    "Auvergne": "03 15 43 63",
    "Basse-Normandie": "14 50 61",
    "Bourgogne": "21 58 71 89",
    "Bretagne": "22 29 35 56",
    "Centre": "18 28 36 37 41 45",
    "Champagne-Ardenne": "08 10 51 52",
    "Corse": "2A 2B",
    "Franche-Comté": "25 39 70 90",
    "Haute-Normandie": "27 76",
    "Île-de-France": "75 77 78 91 92 93 94 95",
    "Languedoc-Roussillon": "11 30 34 48 66",
    "Limousin": "19 23 87",
    "Lorraine": "54 55 57 88",
    "Midi-Pyrénées": "09 12 31 32 46 65 81 82",
    "Nord-Pas-de-Calais": "59 62",
    "Pays de la Loire": "44 49 53 72 85",
    "Picardie": "02 60 80",
    "Poitou-Charentes": "16 17 79 86",
    "Provence-Alpes-Côte d'Azur": "04 05 06 13 83 84",
    "Rhône-Alpes": "01 07 26 38 42 69 73 74",
}
ancienne_de = {d: n for n, ds in ANCIENNES.items() for d in ds.split()}
noms_anciennes = sorted(ANCIENNES)
com_ancienne = [noms_anciennes.index(ancienne_de[d]) for d in com["code_insee_du_departement"]]
regions = lire("region")
nom_region = dict(zip(regions["code_insee"], regions["nom_officiel"]))
codes_regions = sorted(set(com["code_insee_de_la_region"]))
com_region = [codes_regions.index(r) for r in com["code_insee_de_la_region"]]

# Provinces : table commune par commune de l'atlas d'Ancien Régime ; les terres hors du royaume en 1789 sont nommées à part
lieux = pd.read_csv(os.path.join(BRUT, "lieux_1789.csv"), dtype=str)
province_de = dict(zip(lieux["code_insee"], lieux["province"]))
HORS = {"73": "Savoie", "74": "Savoie", "06": "Comté de Nice", "84": "Comtat Venaissin", "2A": "Corse", "2B": "Corse"}
prov = [province_de.get(c) if isinstance(province_de.get(c), str) else HORS.get(d) for c, d in zip(com["code_insee"], com["code_insee_du_departement"])]
# Les dernières communes sans province prennent celle de leurs voisines
for passe in range(30):
    vides = [i for i, v in enumerate(prov) if v is None]
    if not vides:
        break
    for i in vides:
        autour = [prov[j] for j in voisins[i] if prov[j]]
        if autour:
            prov[i] = max(set(autour), key=autour.count)
noms_provinces = sorted(set(p for p in prov if p))
com_province = [noms_provinces.index(p) if p else -1 for p in prov]
print(f"{len(noms_provinces)} provinces, {sum(p is None for p in prov)} communes sans province")

# Régions agricoles (INSEE, 1946) : liste commune par commune de PierreNansot/pra-shapefiles (codes 2007) ;
# une petite région agricole croise une région agricole et un département ; les trois derniers chiffres de son code INSEE donnent la région agricole
pra = pd.read_csv(os.path.join(BRUT, "pra_communes.csv"), sep=";", dtype=str)
pra_noms = pd.read_csv(os.path.join(BRUT, "pra_liste.csv"), sep=";", dtype=str)
pra_noms["ra"] = pra_noms["code insee"].str[-3:]
# Une région agricole porte les noms de ses petites régions, sans doublon (Mâconnais et Beaujolais viticole, par exemple)
nom_ra = pra_noms.groupby("ra")["Petite région agricole"].agg(lambda v: ", ".join(dict.fromkeys(v)))
ra_de_pra = dict(zip(pra_noms["code pra"], pra_noms["ra"]))
pra["code"] = pra["Code Insee"].map(lambda c: vers.get(c, c))
pra["region_agricole"] = pra["code pra"].map(ra_de_pra).map(nom_ra)
agricole_de = pra.dropna(subset=["region_agricole"]).groupby("code")["region_agricole"].agg(lambda v: v.value_counts().index[0]).to_dict()
agricole = [agricole_de.get(c) for c in com["code_insee"]]
print(f"régions agricoles connues pour {sum(a is not None for a in agricole)} communes")
for passe in range(60):
    vides = [i for i, v in enumerate(agricole) if v is None]
    if not vides:
        break
    for i in vides:
        autour = [agricole[j] for j in voisins[i] if agricole[j]]
        if autour:
            agricole[i] = max(set(autour), key=autour.count)


def recoller(zone):
    # Les petits morceaux détachés d'une zone (moins de 20 communes) rejoignent la zone qui les entoure
    for passe in range(10):
        vu = [-1] * len(zone)
        bouge = 0
        for s0 in range(len(zone)):
            if vu[s0] >= 0:
                continue
            morceau = [s0]
            vu[s0] = s0
            for i in morceau:
                for j in voisins[i]:
                    if vu[j] < 0 and zone[j] == zone[i]:
                        vu[j] = s0
                        morceau.append(j)
            zone_morceaux = morceaux_de.setdefault(zone[s0], [])
            zone_morceaux.append(morceau)
        for z, liste in morceaux_de.items():
            liste.sort(key=len, reverse=True)
            for morceau in liste[1:]:
                if len(morceau) >= 20:
                    continue
                dedans = set(morceau)
                autour = [zone[j] for i in morceau for j in voisins[i] if j not in dedans]
                if autour:
                    nouvelle = max(set(autour), key=autour.count)
                    for i in morceau:
                        zone[i] = nouvelle
                    bouge += 1
        morceaux_de.clear()
        if not bouge:
            break
    return zone


morceaux_de = {}
agricole = recoller(agricole)
noms_agricoles = sorted(set(v for v in agricole if v))
com_agricole = [noms_agricoles.index(v) if v else -1 for v in agricole]
print(f"{len(noms_agricoles)} régions agricoles")

# Régions naturelles (projet Regions_naturelles_corrigees) : preuves de Wikipédia, tracé de Tarrit et accord des voisines, sans fusion
# Chaque morceau d'un seul tenant est une zone ; la carte décide des fusions après la croissance
nat = pd.read_csv(os.path.join(BRUT, "communes_regions_naturelles.csv"), dtype=str)
naturelle_de = dict(zip(nat["code_insee"], nat["region_naturelle"]))
brute = [naturelle_de.get(c) if isinstance(naturelle_de.get(c), str) else None for c in com["code_insee"]]
com_naturelle = [-1] * len(brute)
noms_naturelles = []
sans_nom = 0
for i in range(len(brute)):
    if com_naturelle[i] >= 0:
        continue
    if brute[i] is None:
        sans_nom += 1
    k = len(noms_naturelles)
    noms_naturelles.append(brute[i] or f"Sans nom {sans_nom}")
    pile = [i]
    com_naturelle[i] = k
    while pile:
        a = pile.pop()
        for b in voisins[a]:
            if com_naturelle[b] < 0 and brute[b] == brute[i]:
                com_naturelle[b] = k
                pile.append(b)
print(f"régions naturelles : {sum(v is not None for v in brute)} communes classées, {sans_nom} morceaux sans nom")
print(f"{len(noms_naturelles)} régions naturelles")

# ---------------------------------------------------------------------------
# Pôles : préfectures, sous-préfectures, sièges d'EPCI, métropoles
# ---------------------------------------------------------------------------
deps = lire("departement").sort_values("code_insee").reset_index(drop=True)
dep_codes = deps["code_insee"].tolist()
dep_idx = {d: i for i, d in enumerate(dep_codes)}
prefs = com[com["statut"].isin(["Préfecture", "Préfecture de région", "Capitale d'Etat"])]
pref_hist = {d: int(i) for d, i in zip(prefs["code_insee_du_departement"], prefs["idx"])}
souspref = com[com["statut"] == "Sous-préfecture"]

epci = lire("epci")
sieges = lire("chef_lieu_d_epci")
siege_de = dict(zip(sieges["code_siren"], sieges["code_insee_de_la_commune_siege"]))
epci_codes = sorted(epci["code_siren"])
epci_idx = {e: i for i, e in enumerate(epci_codes)}
com_epci = [epci_idx.get(str(s).split("/")[0], -1) for s in com["codes_siren_des_epci"]]
membres = epci.set_index("code_siren")["codes_insee_des_communes_membres"].str.split("/").to_dict()
pop = dict(zip(com["code_insee"], com["population"]))

# Préfecture de la discussion finale : commune la plus peuplée de l'EPCI où tombe le centroïde du département
pref_centre = {}
for d, geom in zip(deps["code_insee"], deps.geometry):
    dedans = com[com.contains(geom.centroid)]
    c = dedans["code_insee"].iloc[0] if len(dedans) else com.iloc[com.distance(geom.centroid).idxmin()]["code_insee"]
    e = com.loc[idx[c], "codes_siren_des_epci"].split("/")[0]
    meilleur = max(membres.get(e, [c]), key=lambda m: pop.get(m, 0))
    pref_centre[d] = int(idx[meilleur]) if meilleur in idx else int(idx[c])

# Métropoles : préfectures membres d'une métropole (et Lyon), plus les ajouts de la discussion
nature = dict(zip(epci["code_siren"], epci["nature"]))
metro_com = set(c for e, m in membres.items() if nature[e] == "Métropole" for c in m)
metro = sorted(set(d for d, i in pref_hist.items() if com.loc[i, "code_insee"] in metro_com or d == "69") | set(METRO_AJOUTS))
print(f"{len(pref_hist)} préfectures, {len(souspref)} sous-préfectures, {len(sieges)} sièges d'EPCI, {len(metro)} départements-métropoles")

# ---------------------------------------------------------------------------
# Écriture
# ---------------------------------------------------------------------------
paires_set = set(paires)
extra = [k for k in autoroutes]
aretes = paires + liaisons + extra
graphe = {
    "communes": {
        "code": com["code_insee"].tolist(),
        "nom": com["nom_officiel"].tolist(),
        "x": [round(v / 1000, 3) for v in pos[:, 0]],
        "y": [round(v / 1000, 3) for v in pos[:, 1]],
        "pop": [int(p) for p in com["population"]],
        "surface": [round(float(s), 2) for s in surface],
        "zmin": [None if math.isnan(v) else int(v) for v in com["zmin"]],
        "zmax": [None if math.isnan(v) else int(v) for v in com["zmax"]],
        "dep": [dep_idx[d] for d in com["code_insee_du_departement"]],
        "epci": com_epci,
        "region": com_region,
        "ancienne": com_ancienne,
        "province": com_province,
        "agricole": com_agricole,
        "naturelle": com_naturelle,
    },
    "aretes": {
        "a": [a for a, b in aretes],
        "b": [b for a, b in aretes],
        "bassin": [int(bassin_arete.get(k, 0)) for k in range(len(aretes))],
        "type": [0] * len(paires) + [1] * len(liaisons) + [2] * len(extra),
        "longueur": [0] * (len(paires) + len(liaisons)) + [round(autoroutes[k], 2) for k in extra],
        "canal": [int(k in canal_aretes) for k in paires] + [0] * (len(liaisons) + len(extra)),
        "limite": [round(sum(float(np.hypot(*np.diff(arcs_xy[k], axis=0).T).sum()) for k in arcs_de[q]) / 1000, 2) for q in paires] + [0] * (len(liaisons) + len(extra)),
    },
    "departements": {
        "code": dep_codes,
        "nom": deps["nom_officiel"].tolist(),
        "pref_hist": [pref_hist[d] for d in dep_codes],
        "pref_centre": [pref_centre[d] for d in dep_codes],
        "metro": [d in metro for d in dep_codes],
    },
    "sous_prefectures": {
        "commune": souspref["idx"].astype(int).tolist(),
    },
    "sieges_epci": sorted(set(int(idx[c]) for c in siege_de.values() if c in idx)),
    "cas": {k: int(idx[v]) for k, v in CAS.items()},
    "rivieres": lignes,
    "autoroutes": traces_autoroutes,
    "canaux": traces_canaux,
    "decoupages": {
        "region": [nom_region[c] for c in codes_regions],
        "ancienne": noms_anciennes,
        "province": noms_provinces,
        "agricole": noms_agricoles,
        "naturelle": noms_naturelles,
    },
}
json.dump(graphe, open(os.path.join(SORTIE, "graphe.json"), "w"), ensure_ascii=False, separators=(",", ":"))
os.remove(tmp)
print(f"Écrit : {SORTIE}")
