# Redécoupage des départements par le temps de trajet

Carte interactive qui redessine les départements de France métropolitaine (Corse comprise) : chaque commune rejoint le pôle qu'elle atteint le plus vite par la route. Les règles se combinent depuis la barre du haut, et l'animation montre les territoires qui poussent depuis les préfectures.

**[Ouvrir la carte en ligne](https://labcoqarm.github.io/redecoupage-departements/)**

![Version finale](docs/img/apercu.png)

## Ce que l'on peut régler

| Groupe | Options |
|---|---|
| Pôles | préfectures historiques ou commune la plus peuplée de l'EPCI au centre du département ; sous-préfectures (poids selon la population) ; sièges d'EPCI ; force de montée (un pôle en altitude porte plus loin en montagne) |
| Métropoles | aucune, poids réduit, plafonnées à leur département, débordement autorisé entre métropoles ; Grand Paris (Paris et la petite couronne fusionnés, sans sortir de l'Île-de-France) |
| Réseau | autoroutes (avec ou sans) ; canaux, traités comme des voies favorisées |
| Terrain | pente, altitude, franchissement des grands cours d'eau, ponts |
| Nouvelles préfectures | une sous-préfecture à plus de 1 h, 1 h 30 ou 2 h de toute préfecture devient préfecture si elle dessert mieux une autre sous-préfecture ; option de population minimale (celle du département le moins peuplé aujourd'hui, la Lozère) |
| Limites à respecter | provinces de 1789, régions naturelles, régions agricoles de l'INSEE, régions d'avant 2016 ou régions de 2016 ; taille maximale (celle du plus grand département actuel, la Gironde) |
| Nettoyage | connexité à la préfecture, au moins deux voisins du même département, lissage majoritaire |
| Équilibre | rééquilibrage des surfaces ou des populations vers la bande Q1-Q3 des départements actuels |
| Communes | n'importe quelle commune peut devenir préfecture, préfecture d'un nouveau département, sous-préfecture, perdre son rôle de pôle ou être rattachée à un département ; les cas de la discussion d'origine (Chalon, Brest, Reims, Saint-Malo, Bayonne, Le Havre, Sarrebourg) sont proposés |
| Réglages fins | un curseur par coefficient : vitesses, effet de la pente et de l'altitude, pénalité des cours d'eau, seuil de population d'un pont, poids des pôles, seuil du lissage |
| Fonds | relief (altitude par commune), provinces de 1789, régions naturelles, régions agricoles de l'INSEE, régions d'avant 2016, régions de 2016, limites actuelles |

## Méthode

Le calcul tourne dans le navigateur, sur le graphe des 34 746 communes (deux communes sont reliées si elles se touchent). Chaque pôle avance à la vitesse de son poids et s'arrête là où il rencontre un autre territoire : c'est une croissance concurrente, qui donne des départements d'un seul tenant.

- Le coût d'un passage vaut la distance entre les chefs-lieux, majorée de 25 % de détour, multipliée par `1 + 0,18 × pente %` (borné à 10) et `1 + 0,6 × (altitude − 400 m) / 1000`.
- Un grand cours d'eau ajoute `100 × (bassin / 100 000 km²)^0,6` km, entre 3 et 120 km, seulement s'il suit la limite entre les deux communes. Une commune à cheval sur le fleuve n'est pas coupée. La pénalité tombe à 10 % là où une commune riveraine dépasse le seuil de population choisi pour un pont.
- Les autoroutes relient à 130 km/h les communes traversées successivement par une voie express ; les canaux réduisent le coût à 60 % de la distance, sans relief ni franchissement.
- Les durées affichées sont des équivalents à 80 km/h sur ce coût.

![Croissance depuis les préfectures](docs/img/croissance.png)

## Limites

- Le graphe des communes remplace le réseau routier : les trajets sont approchés, et les autoroutes viennent d'une couche mondiale au 1:10 000 000 (Natural Earth).
- Les ponts sont supposés dans les communes riveraines peuplées, faute de couche des ponts.
- Le relief vient des altitudes minimale et maximale de chaque commune, pas d'un MNT.
- Seuls les grands cours d'eau de Natural Earth sont pris en compte (Loire, Rhône, Seine, Garonne, Dordogne et quelques autres) ; l'Isère, l'Oise ou l'Hérault manquent.
- Les canaux sont tracés par les villes qu'ils desservent, pas par leur tracé réel.
- Les régions naturelles (404 noms, qui forment 439 zones d'un seul tenant) sont attribuées commune par commune : les communes que Wikipédia situe avec certitude (listes, liens, phrases explicites) servent de repères, le tracé de Tarrit complète, et les limites se déplacent par le vote des communes voisines (un grand cours d'eau compte peu dans ce vote). Chaque morceau d'un seul tenant est une zone.
- Les régions agricoles sont les 431 régions agricoles de l'INSEE (1946), définies commune par commune ; une région agricole regroupe ses petites régions de part et d'autre des limites départementales.
- Certaines régions agricoles sont en plusieurs morceaux : les morceaux de moins de 20 communes rejoignent la zone qui les entoure.
- Avec des limites à respecter, une zone sans préfecture reçoit un département, dont la préfecture est la sous-préfecture ou le siège d'EPCI au plus petit temps de trajet moyen pondéré par la population de la zone. Une zone qui n'en contient aucun rejoint d'emblée sa voisine de plus longue limite.
- Les zones se développent d'abord telles quelles ; la fusion se décide après cette croissance. Une région naturelle plus petite que la surface minimale (curseur, 1000 km² par défaut) rejoint la plus petite de ses voisines ; une zone moins peuplée que le seuil (curseur, 100 000 hab. pour les régions naturelles ; la Lozère, 76 486 hab., pour les autres découpages) rejoint la voisine de plus longue limite. Le calcul reprend ensuite avec les zones fusionnées.

## Refaire les données

Les fichiers de `docs/donnees/` sont produits par `scripts/01_preparer.py`, à partir de ces sources placées dans `brut/` :

| Fichier | Source |
|---|---|
| `ade.gpkg` | IGN, ADMIN EXPRESS COG CARTO PE, édition 2026 (Lambert-93, France métropolitaine) |
| `villes.csv` | `villes_france.csv` (altitudes minimale et maximale par commune), dépôt `VincentGuyader/locate` |
| `ne_10m_rivers_lake_centerlines.geojson`, `ne_10m_rivers_europe.geojson`, `ne_roads.geojson` | Natural Earth (`nvkelso/natural-earth-vector`) |
| `lieux_1789.csv` | Atlas d'Ancien Régime (`t-fressin/atlas-ancien-regime`), CC BY-SA 4.0 |
| `communes_regions_naturelles.csv` | région naturelle de chaque commune (projet Regions_naturelles_corrigees) |
| `pra_communes.csv`, `pra_liste.csv` | `PierreNansot/pra-shapefiles` (licence MIT), petites régions agricoles par commune (codes 2007) |

```bash
npm install
pip install -r requirements.txt
python scripts/01_preparer.py
cd docs && python -m http.server 8000
```

## Références

- IGN, ADMIN EXPRESS COG CARTO, Licence Ouverte 2.0.
- Natural Earth, domaine public.
- T. Fressin, *Atlas d'Ancien Régime*, provinces d'après les cartes de Milenioscuro (Wikimedia Commons), CC BY-SA 4.0.
- Etalab, `@etalab/decoupage-administratif`.
- P. Nansot, `pra-shapefiles`, petites régions agricoles par commune (licence MIT).
- Carte des régions naturelles de France d'après R. Tarrit, numérisée dans le dépôt `defuneste/region_nats` (noms et premier tracé des régions naturelles).
- Wikipédia, articles des régions naturelles et des communes, CC BY-SA 4.0.

## Licence

Code (`docs/*.js`, `docs/index.html`, `scripts/`) : licence MIT, voir `LICENSE`.

Données dérivées (`docs/donnees/`) : CC BY-SA 4.0, parce qu'elles reprennent l'Atlas d'Ancien Régime et Wikipédia, tous deux sous cette licence. Les sources gardent leurs propres licences.
