// Moteur du redécoupage : croissance concurrente des territoires depuis les pôles, puis nettoyages
"use strict";

const BAC = 15; // pénalité d'un pont ou d'un bac vers une île, en km
const DETOUR = 1.25; // la route est plus longue que la ligne droite entre deux chefs-lieux

// Réglages fins, modifiables par curseur
const REGLAGES = {
  vitesse: 80,
  kPente: 0.18,
  kAlt: 0.6,
  kRiv: 1,
  popPont: 2000,
  kMontee: 0.5,
  wMetro: 0.85,
  wSpMin: 0.55,
  wSpMax: 0.72,
  wSiege: 0.4,
  wForce: 1.35,
  vAutoroute: 130,
  kCanal: 0.6,
  seuilLissage: 0.45,
  rayonPromo: 30,
  surfNat: 1000,
  popNat: 100000,
};

class Tas {
  // Tas binaire minimal : clé flottante, valeur entière, pôle entier
  constructor(n) {
    this.k = new Float64Array(n);
    this.v = new Int32Array(n);
    this.p = new Int32Array(n);
    this.n = 0;
  }
  grandir() {
    for (const c of ["k", "v", "p"]) {
      const t = new this[c].constructor(this[c].length * 2);
      t.set(this[c]);
      this[c] = t;
    }
  }
  pousser(k, v, p) {
    if (this.n === this.k.length) this.grandir();
    let i = this.n++;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (this.k[j] <= k) break;
      this.k[i] = this.k[j];
      this.v[i] = this.v[j];
      this.p[i] = this.p[j];
      i = j;
    }
    this.k[i] = k;
    this.v[i] = v;
    this.p[i] = p;
  }
  tirer() {
    const r = [this.k[0], this.v[0], this.p[0]];
    const k = this.k[--this.n];
    const v = this.v[this.n];
    const p = this.p[this.n];
    let i = 0;
    while (true) {
      let j = 2 * i + 1;
      if (j >= this.n) break;
      if (j + 1 < this.n && this.k[j + 1] < this.k[j]) j++;
      if (this.k[j] >= k) break;
      this.k[i] = this.k[j];
      this.v[i] = this.v[j];
      this.p[i] = this.p[j];
      i = j;
    }
    this.k[i] = k;
    this.v[i] = v;
    this.p[i] = p;
    return r;
  }
}

class Moteur {
  constructor(g) {
    const c = g.communes;
    this.g = g;
    this.n = c.code.length;
    this.dep = Int32Array.from(c.dep);
    this.pop = Float64Array.from(c.pop);
    this.surf = Float64Array.from(c.surface);
    this.nbDep = g.departements.code.length;
    this.codeDep = (code) => g.departements.code.indexOf(code);
    this.decoupage = { region: c.region, ancienne: c.ancienne, province: c.province, agricole: c.agricole, naturelle: c.naturelle };
    this.idf = g.decoupages.region.indexOf("Île-de-France");
    // Relief par commune : pente moyenne approchée et altitude du chef-lieu
    this.pente = new Float64Array(this.n);
    this.alt = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const z0 = c.zmin[i] ?? 100;
      const z1 = c.zmax[i] ?? z0;
      this.pente[i] = (100 * (z1 - z0)) / (2 * Math.sqrt(Math.max(this.surf[i], 0.5) * 1e6));
      this.alt[i] = z0 + 0.35 * (z1 - z0);
    }
    // Liste d'adjacence compacte
    const a = g.aretes.a;
    const b = g.aretes.b;
    const deg = new Int32Array(this.n + 1);
    for (let e = 0; e < a.length; e++) {
      deg[a[e] + 1]++;
      deg[b[e] + 1]++;
    }
    for (let i = 0; i < this.n; i++) deg[i + 1] += deg[i];
    this.debut = deg;
    this.voisin = new Int32Array(deg[this.n]);
    this.arete = new Int32Array(deg[this.n]);
    const rempli = deg.slice(0, this.n);
    for (let e = 0; e < a.length; e++) {
      this.voisin[rempli[a[e]]] = b[e];
      this.arete[rempli[a[e]]++] = e;
      this.voisin[rempli[b[e]]] = a[e];
      this.arete[rempli[b[e]]++] = e;
    }
    this.longueur = new Float64Array(a.length);
    for (let e = 0; e < a.length; e++) {
      this.longueur[e] = g.aretes.type[e] === 2 ? g.aretes.longueur[e] : Math.hypot(c.x[a[e]] - c.x[b[e]], c.y[a[e]] - c.y[b[e]]) * DETOUR;
    }
    this.surfReelle = this.parLabel(this.dep, this.surf, this.nbDep);
    this.popReelle = this.parLabel(this.dep, this.pop, this.nbDep);
    this.surfMax = Math.max(...this.surfReelle);
    this.popMin = Math.min(...Array.from(this.popReelle).filter((v) => v > 0));
    // Commune la plus peuplée de chaque zone (province, région), pour les zones sans préfecture
    this.plusPeuplee = {};
    for (const [cle, z] of Object.entries(this.decoupage)) {
      const m = new Map();
      for (let i = 0; i < this.n; i++) if (z[i] >= 0 && (!m.has(z[i]) || this.pop[i] > this.pop[m.get(z[i])])) m.set(z[i], i);
      this.plusPeuplee[cle] = m;
    }

  }

  parLabel(lab, valeur, nb) {
    const s = new Float64Array(nb);
    for (let i = 0; i < this.n; i++) if (lab[i] >= 0) s[lab[i]] += valeur[i];
    return s;
  }

  // Seuil de temps (minutes) converti en coût (km équivalents à la vitesse de base)
  km(minutes, r) {
    return (minutes / 60) * r.vitesse;
  }

  // Coût de chaque liaison (km équivalents) selon les frictions et les réseaux activés
  couts(p, r) {
    const g = this.g.aretes;
    const cout = new Float64Array(g.a.length);
    for (let e = 0; e < g.a.length; e++) {
      const i = g.a[e];
      const j = g.b[e];
      if (g.type[e] === 2) {
        cout[e] = p.autoroutes ? (this.longueur[e] * r.vitesse) / r.vAutoroute : Infinity;
        continue;
      }
      if (p.canaux && g.canal[e]) {
        cout[e] = this.longueur[e] * r.kCanal;
        continue;
      }
      let f = 1;
      if (p.pente) f *= Math.min(Math.max(1 + (r.kPente * (this.pente[i] + this.pente[j])) / 2, 1), 10);
      if (p.altitude) f *= 1 + (r.kAlt * Math.max((this.alt[i] + this.alt[j]) / 2 - 400, 0)) / 1000;
      let c = this.longueur[e] * f;
      if (p.rivieres && g.bassin[e] > 300) {
        let pen = Math.min(Math.max(100 * Math.pow(g.bassin[e] / 100000, 0.6), 3), 120) * r.kRiv;
        if (p.ponts && Math.max(this.pop[i], this.pop[j]) >= r.popPont) pen *= 0.1;
        c += pen;
      }
      if (g.type[e] === 1) c += BAC;
      cout[e] = c;
    }
    return cout;
  }

  // Dijkstra depuis plusieurs sources : distance et indice de la source la plus proche
  dijkstra(sources, cout, limite = Infinity) {
    const d = new Float64Array(this.n).fill(Infinity);
    const src = new Int32Array(this.n).fill(-1);
    const tas = new Tas(1 << 16);
    sources.forEach((s, k) => {
      d[s] = 0;
      src[s] = k;
      tas.pousser(0, s, k);
    });
    while (tas.n) {
      const [t, i, k] = tas.tirer();
      if (t > d[i] || t > limite) continue;
      for (let q = this.debut[i]; q < this.debut[i + 1]; q++) {
        const j = this.voisin[q];
        const nt = t + cout[this.arete[q]];
        if (nt < d[j]) {
          d[j] = nt;
          src[j] = k;
          tas.pousser(nt, j, k);
        }
      }
    }
    return { d, src };
  }

  // Croissance concurrente : chaque pôle avance à la vitesse de son poids, sans traverser le territoire des autres
  croissance(poles, cout, p, poidsLabel, nbLabels) {
    const lab = new Int32Array(this.n).fill(-1);
    const temps = new Float64Array(this.n).fill(Infinity);
    const taille = new Float64Array(nbLabels);
    const tas = new Tas(1 << 17);
    const w = poles.map((o) => o.w * (poidsLabel ? poidsLabel[o.label] : 1));
    poles.forEach((o, k) => tas.pousser(0, o.noeud, k));
    while (tas.n) {
      const [t, i, k] = tas.tirer();
      if (lab[i] >= 0) continue;
      const l = poles[k].label;
      if (!this.autorise(i, l, p, poles[k].force)) continue;
      if (p.tailleMax && taille[l] + this.surf[i] > this.surfMax && !poles[k].force) continue;
      lab[i] = l;
      temps[i] = t;
      taille[l] += this.surf[i];
      for (let q = this.debut[i]; q < this.debut[i + 1]; q++) {
        const j = this.voisin[q];
        if (lab[j] < 0) tas.pousser(t + cout[this.arete[q]] / w[k], j, k);
      }
    }
    return { lab, temps };
  }

  // Contraintes : métropoles plafonnées, Grand Paris dans l'Île-de-France, limites régionales
  autorise(i, l, p, force) {
    if (force) return true;
    if (p.limites !== "aucune" && this.zones[i] !== this.zoneLabel[l]) return false;
    if (p.grandParis && l === this.paris) return this.decoupage.region[i] === this.idf;
    if (p.metro !== "plafond" && p.metro !== "entre") return true;
    if (l >= this.nbDep || !this.labelMetro[l]) return true;
    const r = this.dep[i];
    if (r === l) return true;
    return p.metro === "entre" && this.g.departements.metro[r];
  }

  // Liste des pôles : préfectures, règles par commune, nouvelles préfectures, sous-préfectures, sièges
  poles(p, r, cout, exclues) {
    const g = this.g;
    const D = g.departements;
    const montee = (i) => (p.montee ? 1 + (r.kMontee * Math.max(this.alt[i] - 400, 0)) / 1000 : 1);
    const pref = (p.prefectures === "centre" ? D.pref_centre : D.pref_hist).slice();
    const actif = new Array(this.nbDep).fill(true);
    const regles = p.regles || [];
    for (const rg of regles) {
      if (rg.action === "remplace") pref[this.dep[rg.c]] = rg.c;
    }
    const retirees = new Set(regles.filter((rg) => rg.action === "retirer").map((rg) => rg.c));
    pref.forEach((i, d) => {
      if (retirees.has(i)) actif[d] = false;
    });
    this.paris = this.codeDep("75");
    const petiteCouronne = ["92", "93", "94"].map(this.codeDep);
    if (p.grandParis) for (const d of petiteCouronne) actif[d] = false;
    this.labelMetro = D.metro.slice();
    const poles = [];
    pref.forEach((i, d) => {
      if (actif[d]) poles.push({ noeud: i, label: d, w: (this.labelMetro[d] && p.metro !== "off" ? r.wMetro : 1) * montee(i), type: "pref" });
    });
    // Nouveaux départements demandés à la main
    let nbLabels = this.nbDep;
    for (const rg of regles) {
      if (rg.action !== "nouvelle") continue;
      poles.push({ noeud: rg.c, label: nbLabels++, w: montee(rg.c), type: "nouvelle", main: true });
    }
    // Zone (région ou province) de chaque département : celle de sa préfecture
    // Une case par label possible : départements, nouveaux départements, zones sans préfecture, promotions
    this.zoneLabel = new Int32Array(this.n).fill(-1);
    const zone = p.limites !== "aucune" ? this.zones : null;
    for (const o of poles) if (zone) this.zoneLabel[o.label] = zone[o.noeud];
    // Une zone sans préfecture reçoit un département : sa préfecture est la sous-préfecture ou le siège d'EPCI
    // le plus accessible pour la population de la zone (temps moyen pondéré par les habitants, sans sortir de la zone)
    this.zonesSansPole = [];
    if (zone) {
      const couvertes = new Set(poles.map((o) => zone[o.noeud]));
      const candidats = new Map();
      for (const i of g.sous_prefectures.commune.concat(g.sieges_epci)) {
        if (retirees.has(i) || couvertes.has(zone[i])) continue;
        if (!candidats.has(zone[i])) candidats.set(zone[i], new Set());
        candidats.get(zone[i]).add(i);
      }
      for (const z of this.tailleZones.keys()) {
        if (couvertes.has(z)) continue;
        const liste = candidats.get(z);
        if (!liste) {
          this.zonesSansPole.push(z);
          continue;
        }
        let best = -1;
        let note = [Infinity, Infinity];
        for (const c of liste) {
          const n = this.excentricite(c, cout);
          if (n[0] < note[0] || (n[0] === note[0] && n[1] < note[1])) {
            note = n;
            best = c;
          }
        }
        this.zoneLabel[nbLabels] = z;
        poles.push({ noeud: best, label: nbLabels++, w: montee(best), type: "nouvelle", zone: true });
      }
    }
    // Préfecture la plus rapide depuis chaque commune, dans la même zone si les limites sont imposées
    const prefPoles = poles.slice();
    const base = this.dijkstra(prefPoles.map((o) => o.noeud), cout);
    const rattache = (i) => {
      let k = base.src[i];
      if (zone && k >= 0 && zone[prefPoles[k].noeud] !== zone[i]) {
        const x = g.communes.x;
        const y = g.communes.y;
        let best = Infinity;
        prefPoles.forEach((o, q) => {
          if (zone[o.noeud] !== zone[i]) return;
          const dd = Math.hypot(x[o.noeud] - x[i], y[o.noeud] - y[i]);
          if (dd < best) {
            best = dd;
            k = q;
          }
        });
      }
      return k >= 0 ? prefPoles[k].label : this.dep[i];
    };
    const forces = new Map();
    for (const rg of regles) if (rg.action === "rattacher") forces.set(rg.c, rg.cible);
    const estPref = new Set(prefPoles.map((o) => o.noeud));
    let sp = g.sous_prefectures.commune.filter((i) => !estPref.has(i) && !retirees.has(i));
    if (p.grandParis) sp = sp.concat(petiteCouronne.map((d) => pref[d]));
    for (const rg of regles) if (rg.action === "sous" && !sp.includes(rg.c)) sp.push(rg.c);
    const lp = sp.map((i) => Math.log(Math.max(this.pop[i], 1)));
    const lmin = Math.min(...lp);
    const lmax = Math.max(...lp);
    const nouvelles = [];
    const attache = new Map();
    // Promotion : une sous-préfecture trop loin de toute préfecture devient préfecture, la plus lointaine d'abord
    if (p.promotion > 0) {
      const seuil = this.km(p.promotion, r);
      const rayon = seuil + this.km(r.rayonPromo, r);
      const candidates = sp.filter((i) => base.d[i] > seuil && !forces.has(i) && !exclues.has(i)).sort((x, y) => base.d[y] - base.d[x]);
      const pris = new Set();
      const meilleure = new Map(sp.map((i) => [i, base.d[i]]));
      for (const c of candidates) {
        if (pris.has(c)) continue;
        const dc = this.dijkstra([c], cout, rayon).d;
        const gagnees = sp.filter((s) => s !== c && !pris.has(s) && !forces.has(s) && dc[s] <= rayon && dc[s] < meilleure.get(s) && (!zone || zone[s] === zone[c]));
        if (!gagnees.length) continue;
        const l = nbLabels++;
        nouvelles.push({ noeud: c, label: l, sous: gagnees });
        if (zone) this.zoneLabel[l] = zone[c];
        pris.add(c);
        for (const s of gagnees) {
          pris.add(s);
          attache.set(s, l);
          meilleure.set(s, dc[s]);
        }
        poles.push({ noeud: c, label: l, w: montee(c), type: "nouvelle" });
      }
    }
    const promues = new Set(nouvelles.map((o) => o.noeud));
    if (p.sousPref || p.grandParis) {
      sp.forEach((i, k) => {
        if (promues.has(i) || forces.has(i)) return;
        const pc = p.grandParis && petiteCouronne.some((d) => pref[d] === i);
        if (!p.sousPref && !pc) return;
        const w = r.wSpMin + ((r.wSpMax - r.wSpMin) * (lp[k] - lmin)) / (lmax - lmin || 1);
        poles.push({ noeud: i, label: pc ? this.paris : attache.get(i) ?? rattache(i), w: w * montee(i), type: "sp" });
      });
    }
    for (const [i, d] of forces) poles.push({ noeud: i, label: d, w: r.wForce * montee(i), type: "force", force: true });
    if (p.sieges) {
      const deja = new Set(poles.map((o) => o.noeud));
      for (const i of g.sieges_epci) {
        if (deja.has(i)) continue;
        poles.push({ noeud: i, label: attache.get(i) ?? rattache(i), w: r.wSiege * montee(i), type: "siege" });
      }
    }
    return { poles, nouvelles, nbLabels };
  }

  // Fusionne chaque zone faible avec la voisine qui partage avec elle la plus longue limite
  fusionner(faibles, parent) {
    const z = this.zones;
    const cibles = new Set(faibles);
    const contact = new Map();
    const g = this.g.aretes;
    for (let e = 0; e < g.a.length; e++) {
      if (g.type[e] !== 0) continue;
      const za = z[g.a[e]];
      const zb = z[g.b[e]];
      if (za === zb) continue;
      for (const [x, y] of [[za, zb], [zb, za]]) {
        if (!cibles.has(x)) continue;
        if (!contact.has(x)) contact.set(x, new Map());
        contact.get(x).set(y, (contact.get(x).get(y) || 0) + g.limite[e]);
      }
    }
    let n = 0;
    const touchees = new Set();
    for (const x of faibles) {
      if (touchees.has(x) || !contact.has(x)) continue;
      let best = -1;
      let note = -1;
      for (const [y, km] of contact.get(x)) {
        if (touchees.has(y)) continue;
        const v = km;
        if (v > note) {
          best = y;
          note = v;
        }
      }
      if (best < 0) continue;
      parent.set(x, best);
      touchees.add(x);
      touchees.add(best);
      n++;
    }
    return n;
  }

  // Longueur de limite entre zones de base voisines (bacs comptés pour un mètre), calculée une fois par découpage
  limitesZones(cle) {
    this.cacheLimites = this.cacheLimites || {};
    if (this.cacheLimites[cle]) return this.cacheLimites[cle];
    const base = this.decoupage[cle];
    const g = this.g.aretes;
    const m = new Map();
    for (let e = 0; e < g.a.length; e++) {
      if (g.type[e] === 2) continue;
      const za = base[g.a[e]];
      const zb = base[g.b[e]];
      if (za === zb) continue;
      const k = za < zb ? za * 100000 + zb : zb * 100000 + za;
      m.set(k, (m.get(k) || 0) + g.limite[e] + 0.001);
    }
    this.cacheLimites[cle] = [...m].map(([k, km]) => [Math.floor(k / 100000), k % 100000, km]);
    return this.cacheLimites[cle];
  }

  // Voisines d'une zone (racine) et longueur de limite commune, d'après les zones de base
  contacts(x, paires, racine) {
    const c = new Map();
    for (const [a, b, km] of paires) {
      const ra = racine(a);
      const rb = racine(b);
      if (ra === rb || (ra !== x && rb !== x)) continue;
      const y = ra === x ? rb : ra;
      c.set(y, (c.get(y) || 0) + km);
    }
    return c;
  }

  // Chaque zone de la liste rejoint, l'une après l'autre, sa voisine de plus longue limite
  absorber(liste, parent, cle) {
    const racine = (z) => {
      while (parent.has(z)) z = parent.get(z);
      return z;
    };
    const paires = this.limitesZones(cle);
    let n = 0;
    for (const z of liste) {
      const x = racine(z);
      let best = -1;
      let km = -1;
      for (const [y, v] of this.contacts(x, paires, racine)) {
        if (v > km) {
          best = y;
          km = v;
        }
      }
      if (best < 0) continue;
      parent.set(x, best);
      n++;
    }
    return n;
  }

  // Après la première croissance : une zone dont le territoire est trop petit (régions naturelles) fusionne avec la plus petite de ses voisines,
  // une zone trop peu peuplée avec la voisine qui partage la plus longue limite ; on recommence jusqu'à ce que toutes passent
  deciderFusions(lab, parent, p, r) {
    const racine = (z) => {
      while (parent.has(z)) z = parent.get(z);
      return z;
    };
    const base = this.decoupage[p.limites];
    const paires = this.limitesZones(p.limites);
    const surfMin = p.limites === "naturelle" ? r.surfNat : 0;
    const popMin = p.limites === "naturelle" ? r.popNat : this.popMin;
    let nSurf = 0;
    let nPop = 0;
    const isolees = new Set();
    for (let passe = 0; passe < 3000; passe++) {
      const aire = new Map();
      const pop = new Map();
      for (let i = 0; i < this.n; i++) {
        if (lab[i] < 0) continue;
        const z = racine(base[i]);
        aire.set(z, (aire.get(z) || 0) + this.surf[i]);
        pop.set(z, (pop.get(z) || 0) + this.pop[i]);
      }
      const petites = [...aire].filter(([z, a]) => a < surfMin && !isolees.has(z)).sort((u, v) => u[1] - v[1]);
      const vides = [...pop].filter(([z, v]) => v < popMin && !isolees.has(z)).sort((u, v) => u[1] - v[1]);
      const parSurface = petites.length > 0;
      const x = parSurface ? petites[0][0] : vides.length ? vides[0][0] : -1;
      if (x < 0) break;
      const contact = this.contacts(x, paires, racine);
      let best = -1;
      for (const [y, km] of contact) {
        if (!aire.has(y)) continue;
        if (best < 0) best = y;
        else if (parSurface ? aire.get(y) < aire.get(best) : km > contact.get(best)) best = y;
      }
      if (best < 0) {
        // Zone sans voisine atteinte (île) : elle reste telle quelle
        isolees.add(x);
        continue;
      }
      parent.set(x, best);
      if (parSurface) nSurf++;
      else nPop++;
    }
    const journal = [];
    if (nSurf) journal.push(`${nSurf} zones de moins de ${surfMin} km² fusionnées après croissance avec leur plus petite voisine`);
    if (nPop) journal.push(`${nPop} zones de moins de ${Math.round(popMin).toLocaleString("fr-FR")} hab. fusionnées après croissance avec la voisine de plus longue limite`);
    return { n: nSurf + nPop, journal };
  }

  // Depuis la commune c, sans sortir de sa zone : nombre de communes hors d'atteinte, puis temps moyen pondéré par la population
  excentricite(c, cout) {
    const zone = this.zones;
    const z = zone[c];
    const d = new Map([[c, 0]]);
    const tas = new Tas(256);
    tas.pousser(0, c, 0);
    let somme = 0;
    let poids = 0;
    while (tas.n) {
      const [t, i] = tas.tirer();
      if (t > d.get(i)) continue;
      somme += t * this.pop[i];
      poids += this.pop[i];
      for (let q = this.debut[i]; q < this.debut[i + 1]; q++) {
        const j = this.voisin[q];
        if (zone[j] !== z) continue;
        const nt = t + cout[this.arete[q]];
        if (nt < (d.has(j) ? d.get(j) : Infinity)) {
          d.set(j, nt);
          tas.pousser(nt, j, 0);
        }
      }
    }
    return [this.tailleZones.get(z) - d.size, poids ? somme / poids : 0];
  }

  voisinsParLabel(i, lab) {
    const cnt = new Map();
    for (let q = this.debut[i]; q < this.debut[i + 1]; q++) {
      if (this.g.aretes.type[this.arete[q]] === 2) continue;
      const l = lab[this.voisin[q]];
      cnt.set(l, (cnt.get(l) || 0) + 1);
    }
    return cnt;
  }

  // Une commune peut passer au label l si les contraintes de limites le permettent
  peutPasser(i, l, p) {
    return this.autorise(i, l, p, false);
  }

  // Connexité : chaque département ne garde que la partie reliée à sa préfecture sans en sortir
  connexite(lab, ancres, p) {
    let total = 0;
    for (let passe = 0; passe < 20; passe++) {
      const vu = new Uint8Array(this.n);
      const file = [];
      for (const [l, i] of ancres) {
        if (lab[i] !== l) continue;
        vu[i] = 1;
        file.push(i);
      }
      for (let h = 0; h < file.length; h++) {
        const i = file[h];
        for (let q = this.debut[i]; q < this.debut[i + 1]; q++) {
          const j = this.voisin[q];
          if (this.g.aretes.type[this.arete[q]] === 2) continue;
          if (!vu[j] && lab[j] === lab[i]) {
            vu[j] = 1;
            file.push(j);
          }
        }
      }
      let bouge = 0;
      for (let i = 0; i < this.n; i++) {
        if (vu[i]) continue;
        let best = -1;
        let nb = 0;
        for (const [l, c] of this.voisinsParLabel(i, lab)) if (l !== lab[i] && l >= 0 && c > nb && this.peutPasser(i, l, p)) {
          best = l;
          nb = c;
        }
        if (best >= 0) {
          lab[i] = best;
          bouge++;
        }
      }
      total += bouge;
      if (!bouge) break;
    }
    return total;
  }

  // Chaque commune doit toucher au moins deux communes de son département, sinon elle bascule
  deuxVoisins(lab, proteges, p) {
    let total = 0;
    for (let passe = 0; passe < 30; passe++) {
      let bouge = 0;
      for (let i = 0; i < this.n; i++) {
        if (proteges.has(i)) continue;
        const cnt = this.voisinsParLabel(i, lab);
        const ici = cnt.get(lab[i]) || 0;
        if (ici >= 2) continue;
        let best = lab[i];
        let nb = ici;
        for (const [l, c] of cnt) if (c > nb && this.peutPasser(i, l, p)) {
          best = l;
          nb = c;
        }
        if (best !== lab[i]) {
          lab[i] = best;
          bouge++;
        }
      }
      total += bouge;
      if (!bouge) break;
    }
    return total;
  }

  // Lissage majoritaire, mis à jour en place pour éviter l'oscillation en damier
  lissage(lab, seuil, proteges, p) {
    let total = 0;
    for (let passe = 0; passe < 60; passe++) {
      let bouge = 0;
      for (let i = 0; i < this.n; i++) {
        if (proteges.has(i)) continue;
        const cnt = this.voisinsParLabel(i, lab);
        let deg = 0;
        for (const c of cnt.values()) deg += c;
        if (!deg) continue;
        let best = lab[i];
        let nb = 0;
        for (const [l, c] of cnt) if (c > nb) {
          best = l;
          nb = c;
        }
        if (best !== lab[i] && nb > seuil * deg && this.peutPasser(i, best, p)) {
          lab[i] = best;
          bouge++;
        }
      }
      total += bouge;
      if (!bouge) break;
    }
    return total;
  }

  quartiles(v) {
    const s = Array.from(v).filter((x) => x > 0).sort((a, b) => a - b);
    const q = (f) => s[Math.floor(f * (s.length - 1))];
    return [q(0.25), q(0.5), q(0.75)];
  }

  // Calcul complet pour un jeu de paramètres
  calculer(p, r = REGLAGES) {
    const t0 = performance.now();
    const cout = this.couts(p, r);
    const journal = [];
    // Un nouveau département trop peu peuplé n'est pas créé : on retire sa préfecture et on recommence
    const exclues = new Set();
    // Zones en vigueur : celles du découpage choisi, que l'on fusionne si leur département est trop peu peuplé
    const parent = new Map();
    const racine = (z) => {
      while (parent.has(z)) z = parent.get(z);
      return z;
    };
    const majZones = () => {
      if (p.limites === "aucune") return;
      const base = this.decoupage[p.limites];
      this.zones = Int32Array.from(base, racine);
      this.tailleZones = new Map();
      for (const z of this.zones) this.tailleZones.set(z, (this.tailleZones.get(z) || 0) + 1);
    };
    majZones();
    let fusions = 0;
    // Première croissance : chaque zone se développe telle quelle depuis ses préfectures
    const developper = () => {
      for (let essai = 0; essai < 80 + 500; essai++) {
        ({ poles, nouvelles, nbLabels } = this.poles(p, r, cout, exclues));
        // Une zone sans sous-préfecture ni siège d'EPCI ne peut pas se développer : elle fusionne avec une voisine
        if (this.zonesSansPole.length) {
          const n = this.absorber(this.zonesSansPole, parent, p.limites);
          fusions += n;
          majZones();
          if (n) continue;
        }
        pousse = this.croissance(poles, cout, p, null, nbLabels);
        if (!p.popMin) break;
        const pops = this.parLabel(pousse.lab, this.pop, nbLabels);
        const faibles = nouvelles.filter((o) => pops[o.label] < this.popMin);
        if (!faibles.length) break;
        for (const o of faibles) exclues.add(o.noeud);
      }
    };
    // Avant tout calcul de pôles, une zone qui ne contient ni préfecture, ni sous-préfecture, ni siège d'EPCI rejoint sa voisine de plus longue limite
    if (p.limites !== "aucune") {
      const g = this.g;
      const porteurs = g.sous_prefectures.commune.concat(g.sieges_epci, p.prefectures === "centre" ? g.departements.pref_centre : g.departements.pref_hist);
      const avec = new Set(porteurs.map((i) => this.zones[i]));
      const sans = [...this.tailleZones.keys()].filter((z) => !avec.has(z)).sort((a, b) => this.tailleZones.get(a) - this.tailleZones.get(b));
      fusions += this.absorber(sans, parent, p.limites);
      majZones();
    }
    let poles, nouvelles, nbLabels, pousse;
    developper();
    let premiere = null;
    // Ensuite seulement, la fusion se décide sur les territoires obtenus : trop petits ou trop peu peuplés
    if (p.limites !== "aucune") {
      const decision = this.deciderFusions(pousse.lab, parent, p, r);
      if (decision.n) {
        premiere = { lab: pousse.lab, temps: pousse.temps, nbLabels };
        journal.push(...decision.journal);
        majZones();
        developper();
      }
    }
    if (fusions) journal.push(`${fusions} zones sans préfecture, sous-préfecture ni siège d'EPCI fusionnées avant la croissance avec la voisine de plus longue limite`);
    if (this.zonesSansPole.length) journal.push(`${this.zonesSansPole.length} zones sans sous-préfecture ni siège d'EPCI : pas de département, leurs communes rejoignent les voisines`);
    if (exclues.size) journal.push(`${exclues.size} préfectures non créées : population sous celle du département le moins peuplé (${Math.round(this.popMin).toLocaleString("fr-FR")} hab.)`);
    // Rééquilibrage : le poids d'un département baisse s'il est trop grand, monte s'il est trop petit
    if (p.equilibre !== "off") {
      const val = p.equilibre === "population" ? this.pop : this.surf;
      const [q1, med, q3] = this.quartiles(p.equilibre === "population" ? this.popReelle : this.surfReelle);
      const poidsLabel = new Float64Array(nbLabels).fill(1);
      let meilleur = pousse;
      let meilleurHors = Infinity;
      for (let it = 0; it < 24; it++) {
        const s = this.parLabel(pousse.lab, val, nbLabels);
        let hors = 0;
        for (let l = 0; l < nbLabels; l++) if (s[l] > 0 && (s[l] < q1 || s[l] > q3)) hors++;
        if (hors < meilleurHors) {
          meilleurHors = hors;
          meilleur = pousse;
        }
        if (!hors) break;
        for (let l = 0; l < nbLabels; l++) poidsLabel[l] = Math.min(Math.max(poidsLabel[l] * Math.pow(med / Math.max(s[l], 1), 0.35), 0.2), 5);
        pousse = this.croissance(poles, cout, p, poidsLabel, nbLabels);
      }
      pousse = meilleur;
      journal.push(`Rééquilibrage (${p.equilibre}) : ${meilleurHors} départements hors de la bande Q1-Q3`);
    }
    const lab = pousse.lab.slice();
    // Communes restées sans département (plafond de taille, limites) : elles rejoignent la voisine qui a encore de la place
    let orphelines = 0;
    const taille = this.parLabel(lab, this.surf, nbLabels);
    for (let passe = 0; passe < 50; passe++) {
      let reste = 0;
      for (let i = 0; i < this.n; i++) {
        if (lab[i] >= 0) continue;
        let best = -1;
        let note = -Infinity;
        for (const [l, c] of this.voisinsParLabel(i, lab)) {
          if (l < 0) continue;
          const v = c + (this.peutPasser(i, l, p) ? 100 : 0) + (!p.tailleMax || taille[l] + this.surf[i] <= this.surfMax ? 1000 : 0);
          if (v > note) {
            best = l;
            note = v;
          }
        }
        if (best >= 0) taille[best] += this.surf[i];
        if (best >= 0) {
          lab[i] = best;
          orphelines++;
        } else reste++;
      }
      if (!reste) break;
    }
    let isolees = 0;
    for (let i = 0; i < this.n; i++) if (lab[i] < 0) {
      lab[i] = this.dep[i];
      isolees++;
    }
    if (orphelines) journal.push(`${orphelines} communes hors d'atteinte rattachées à leurs voisines`);
    if (isolees) journal.push(`${isolees} communes sans voisine rattachable laissées dans leur département actuel`);
    const ancres = poles.filter((o) => o.type === "pref" || o.type === "nouvelle").map((o) => [o.label, o.noeud]);
    const proteges = new Set(poles.filter((o) => o.type !== "siege").map((o) => o.noeud));
    if (p.connexite) journal.push(`Connexité : ${this.connexite(lab, ancres, p)} communes rattachées au voisin`);
    if (p.deuxVoisins) journal.push(`Au moins deux voisins : ${this.deuxVoisins(lab, proteges, p)} communes basculées`);
    if (p.lissage) journal.push(`Lissage majoritaire (${Math.round(r.seuilLissage * 100)} %) : ${this.lissage(lab, r.seuilLissage, proteges, p)} communes basculées`);
    if (p.connexite && (p.deuxVoisins || p.lissage)) this.connexite(lab, ancres, p);
    let change = 0;
    for (let i = 0; i < this.n; i++) if (lab[i] !== this.dep[i]) change++;
    const surfaces = this.parLabel(lab, this.surf, nbLabels);
    const pops = this.parLabel(lab, this.pop, nbLabels);
    const actifs = Array.from(surfaces).filter((s) => s > 0).length;
    const chefDe = new Int32Array(nbLabels).fill(-1);
    for (const o of poles) if ((o.type === "pref" || o.type === "nouvelle") && chefDe[o.label] < 0) chefDe[o.label] = o.noeud;
    // L'animation montre la première croissance, zones non fusionnées ; ses départements prennent des numéros à part
    let croissance = pousse.lab;
    let temps = pousse.temps;
    let total = nbLabels;
    if (premiere) {
      croissance = premiere.lab.map((l) => (l >= 0 ? l + nbLabels : -1));
      temps = premiere.temps;
      total = nbLabels + premiere.nbLabels;
    }
    const pad = (a) => {
      const b = new Float64Array(total);
      b.set(a);
      return b;
    };
    const chefTout = new Int32Array(total).fill(-1);
    chefTout.set(chefDe);
    return {
      lab,
      croissance,
      temps,
      poles,
      nouvelles: poles.filter((o) => o.type === "nouvelle"),
      nbLabels: total,
      chefDe: chefTout,
      surfaces: pad(surfaces),
      pops: pad(pops),
      actifs,
      ecart: change / this.n,
      journal,
      duree: performance.now() - t0,
      minutes: (km) => (km / r.vitesse) * 60,
    };
  }
}

if (typeof module !== "undefined") module.exports = { Moteur, REGLAGES };
