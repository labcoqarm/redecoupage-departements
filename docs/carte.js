// Affichage de la carte, barre de paramètres et animation de la croissance
"use strict";

// six teintes sourdes de même clarté, comme sur les cartes administratives imprimées
const PALETTE = ["#e8d9b0", "#c9dcc0", "#c6d7e6", "#ecc9bd", "#dccfe3", "#d9d3bf"];
const LIBRE = "#fbfaf6"; // communes pas encore atteintes : presque blanc, distinct des six teintes
const DUREE_ANIM = 7000;

const DEPART = {
  prefectures: "hist",
  sousPref: false,
  sieges: false,
  montee: false,
  metro: "off",
  grandParis: false,
  autoroutes: false,
  canaux: false,
  pente: false,
  altitude: false,
  rivieres: false,
  ponts: false,
  promotion: 0,
  popMin: false,
  limites: "aucune",
  tailleMax: false,
  connexite: false,
  deuxVoisins: false,
  lissage: false,
  equilibre: "off",
};
const TERRAIN = { pente: true, altitude: true, rivieres: true, ponts: true, montee: true, sousPref: true };
const SCENARIOS = [
  ["Point de départ", {}, []],
  ["Relief et cours d'eau", TERRAIN, []],
  ["Métropoles et cas particuliers", { ...TERRAIN, metro: "entre", promotion: 90, connexite: true, deuxVoisins: true }, ["chalon", "brest", "saint_malo", "bayonne", "le_havre", "sarrebourg"]],
  ["Version finale", { ...TERRAIN, prefectures: "centre", sieges: true, connexite: true, deuxVoisins: true, lissage: true, equilibre: "surface" }, []],
];
// Règles par commune proposées d'après la discussion d'origine
const SUGGESTIONS = [
  ["chalon", "Chalon-sur-Saône préfecture de Saône-et-Loire", "remplace"],
  ["brest", "Brest préfecture du Finistère", "remplace"],
  ["reims", "Reims préfecture de la Marne", "remplace"],
  ["saint_malo", "Saint-Malo rattachée aux Côtes-d'Armor", "rattacher", "22"],
  ["bayonne", "Bayonne rattachée aux Pyrénées-Atlantiques", "rattacher", "64"],
  ["le_havre", "Le Havre rattaché à la Seine-Maritime", "rattacher", "76"],
  ["sarrebourg", "Sarrebourg rattachée à la Meurthe-et-Moselle", "rattacher", "54"],
];
const GROUPES = [
  ["Pôles", [
    ["prefectures", "Préfectures", [["hist", "historiques"], ["centre", "centre du département"]]],
    ["sousPref", "Sous-préfectures"],
    ["sieges", "Sièges d'EPCI"],
    ["montee", "Force de montée"],
  ]],
  ["Métropoles", [
    ["metro", null, [["off", "aucune"], ["poids", "poids réduit"], ["plafond", "plafonnées"], ["entre", "débordement entre elles"]]],
    ["grandParis", "Grand Paris"],
  ]],
  ["Réseau", [
    ["autoroutes", "Autoroutes"],
    ["canaux", "Canaux"],
  ]],
  ["Terrain", [
    ["pente", "Pente"],
    ["altitude", "Altitude"],
    ["rivieres", "Cours d'eau"],
    ["ponts", "Ponts"],
  ]],
  ["Nouvelles préfectures", [
    ["promotion", "au-delà de", [[0, "non"], [60, "1 h"], [90, "1 h 30"], [120, "2 h"]]],
    ["popMin", "Population minimale"],
  ]],
  ["Limites à respecter", [
    ["limites", "régions", [["aucune", "aucune"], ["province", "provinces 1789"], ["naturelle", "naturelles"], ["agricole", "agricoles"], ["ancienne", "avant 2016"], ["region", "2016"]]],
    ["tailleMax", "Taille maximale"],
  ]],
  ["Nettoyage", [
    ["connexite", "Connexité"],
    ["deuxVoisins", "2 voisins"],
    ["lissage", "Lissage"],
  ]],
  ["Équilibre des tailles", [
    ["equilibre", null, [["off", "non"], ["surface", "surface"], ["population", "population"]]],
  ]],
  ["Affichage", [
    ["fond", "Fond", [["aucun", "aucun"], ["relief", "relief"], ["province", "provinces 1789"], ["naturelle", "naturelles"], ["agricole", "agricoles"], ["ancienne", "avant 2016"], ["region", "2016"]]],
    ["voirReel", "Limites actuelles"],
    ["voirReseaux", "Fleuves et réseaux"],
    ["voirPoles", "Pôles"],
  ]],
];
// Curseurs des réglages fins : clé, libellé, minimum, maximum, pas, unité
const CURSEURS = [
  ["Vitesse et réseaux", [
    ["vitesse", "Vitesse de référence", 50, 110, 5, "km/h"],
    ["vAutoroute", "Vitesse sur autoroute", 90, 130, 5, "km/h"],
    ["kCanal", "Coût le long d'un canal", 0.2, 1, 0.05, "× distance"],
  ]],
  ["Terrain", [
    ["kPente", "Effet de la pente", 0, 0.5, 0.01, "par % de pente"],
    ["kAlt", "Effet de l'altitude", 0, 2, 0.05, "par 1000 m au-dessus de 400 m"],
    ["kRiv", "Franchissement des cours d'eau", 0, 3, 0.1, "× pénalité"],
    ["popPont", "Pont si une commune riveraine dépasse", 0, 20000, 500, "hab."],
  ]],
  ["Poids des pôles", [
    ["kMontee", "Force de montée", 0, 1.5, 0.05, "par 1000 m"],
    ["wMetro", "Poids des métropoles", 0.5, 1.5, 0.05, ""],
    ["wSpMin", "Sous-préfecture, petite ville", 0.2, 1, 0.01, ""],
    ["wSpMax", "Sous-préfecture, grande ville", 0.2, 1, 0.01, ""],
    ["wSiege", "Sièges d'EPCI", 0.1, 0.9, 0.05, ""],
    ["wForce", "Communes rattachées à la main", 0.5, 2, 0.05, ""],
  ]],
  ["Création et nettoyage", [
    ["rayonPromo", "Rayon d'absorption d'une nouvelle préfecture", 0, 90, 5, "min au-delà du seuil"],
    ["seuilLissage", "Seuil du lissage majoritaire", 0.35, 0.75, 0.01, "des voisins"],
  ]],
  ["Régions naturelles", [
    ["surfNat", "Surface minimale, sinon fusion avec la plus petite voisine", 0, 3000, 50, "km²"],
    ["popNat", "Population minimale, sinon fusion avec la voisine de plus longue limite", 0, 300000, 10000, "hab."],
  ]],
];

const etat = { ...DEPART, regles: [], fond: "aucun", voirReel: false, voirReseaux: true, voirPoles: true };
const reglages = { ...REGLAGES };
const ecran = document.getElementById("carte");
const ctx = ecran.getContext("2d");
const calque = document.createElement("canvas");
const cctx = calque.getContext("2d");
let G, M, R;
let arcs, arcCom, chemins, boites, grille, ordre, couleurLabel;
let vue = { s: 1, tx: 0, ty: 0 };
let dpr = 1;
let tAnim = Infinity;
let fracAnim = 1;
let tMax = 1;
let lecture = null;
let rempliJusqua = -1;
let bordReel = null;
let bordCote = null;
let traitsRivieres = null;
let traitsCommunes = null;
let traitsReseaux = null;
const centresZones = {};
const bordZones = {};
let survol = -1;

// ---------------------------------------------------------------------------
// Chargement et préparation de la géométrie
// ---------------------------------------------------------------------------
async function charger() {
  const [g, topo] = await Promise.all([fetch("donnees/graphe.json").then((r) => r.json()), fetch("donnees/communes.topo.json").then((r) => r.json())]);
  G = g;
  M = new Moteur(g);
  decoder(topo);
  construireBarre();
  dimensionner();
  cadrer();
  traitsRivieres = construireRivieres();
  bordReel = bordures(M.dep, false);
  bordCote = bordures(null, true);
  traitsCommunes = bordures(null, false);
  traitsReseaux = {
    autoroutes: lignes(G.autoroutes),
    canaux: lignes(G.canaux.map((c) => c.xy)),
  };
  // Centre de chaque province ou région, pour placer son nom
  for (const cle of ["province", "naturelle", "agricole", "ancienne", "region"]) fondZones(cle, G.communes[cle]);
  document.getElementById("attente").remove();
  window.addEventListener("resize", () => {
    dimensionner();
    peindre(true);
  });
  relancer();
}

function decoder(topo) {
  const [sx, sy] = topo.transform.scale;
  const [ox, oy] = topo.transform.translate;
  arcs = topo.arcs.map((arc) => {
    const p = new Float32Array(arc.length * 2);
    let x = 0;
    let y = 0;
    arc.forEach((d, k) => {
      x += d[0];
      y += d[1];
      p[2 * k] = (x * sx + ox) / 1000;
      p[2 * k + 1] = (y * sy + oy) / 1000;
    });
    return p;
  });
  const n = G.communes.code.length;
  arcCom = new Int32Array(arcs.length * 2).fill(-1);
  chemins = new Array(n);
  boites = new Float32Array(n * 4);
  const anneauxDe = new Array(n);
  const objet = topo.objects[Object.keys(topo.objects)[0]];
  for (const geo of objet.geometries) {
    const i = geo.properties.idx;
    const anneaux = geo.type === "Polygon" ? geo.arcs : geo.type === "MultiPolygon" ? geo.arcs.flat() : [];
    anneauxDe[i] = anneaux;
    const chemin = new Path2D();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const anneau of anneaux) {
      let premier = true;
      for (const a of anneau) {
        const k = a >= 0 ? a : ~a;
        if (arcCom[2 * k] < 0) arcCom[2 * k] = i;
        else if (arcCom[2 * k] !== i) arcCom[2 * k + 1] = i;
        const p = arcs[k];
        const m = p.length / 2;
        for (let q = 0; q < m; q++) {
          const r = a >= 0 ? q : m - 1 - q;
          const x = p[2 * r];
          const y = p[2 * r + 1];
          if (premier) {
            chemin.moveTo(x, y);
            premier = false;
          } else chemin.lineTo(x, y);
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      chemin.closePath();
    }
    chemins[i] = chemin;
    boites.set([x0, y0, x1, y1], 4 * i);
  }
  // Grille de 10 km pour retrouver la commune sous le pointeur
  grille = new Map();
  for (let i = 0; i < n; i++) {
    for (let gx = Math.floor(boites[4 * i] / 10); gx <= Math.floor(boites[4 * i + 2] / 10); gx++) {
      for (let gy = Math.floor(boites[4 * i + 1] / 10); gy <= Math.floor(boites[4 * i + 3] / 10); gy++) {
        const c = gx + ":" + gy;
        if (!grille.has(c)) grille.set(c, []);
        grille.get(c).push(i);
      }
    }
  }
  decoder.anneaux = anneauxDe;
}

// Tracé des arcs qui séparent deux labels différents (ou du littoral)
function bordures(lab, cote, filtre) {
  const chemin = new Path2D();
  for (let k = 0; k < arcs.length; k++) {
    const a = arcCom[2 * k];
    const b = arcCom[2 * k + 1];
    if (cote ? b >= 0 : b < 0 || (lab && lab[a] === lab[b])) continue;
    if (filtre && !filtre(a, b)) continue;
    const p = arcs[k];
    chemin.moveTo(p[0], p[1]);
    for (let q = 2; q < p.length; q += 2) chemin.lineTo(p[q], p[q + 1]);
  }
  return chemin;
}

function lignes(liste) {
  const chemin = new Path2D();
  for (const xy of liste) xy.forEach(([x, y], k) => (k ? chemin.lineTo(x, y) : chemin.moveTo(x, y)));
  return chemin;
}

// Teinte hypsométrique : vert en plaine, ocre puis brun et blanc en montagne
function teinteAltitude(z) {
  const paliers = [[0, [214, 226, 196]], [200, [226, 230, 190]], [500, [232, 218, 170]], [1000, [214, 186, 140]], [1600, [186, 160, 130]], [2400, [235, 232, 228]]];
  for (let k = 1; k < paliers.length; k++) {
    if (z <= paliers[k][0]) {
      const [z0, c0] = paliers[k - 1];
      const [z1, c1] = paliers[k];
      const f = Math.max((z - z0) / (z1 - z0), 0);
      return `rgb(${c0.map((v, q) => Math.round(v + f * (c1[q] - v))).join(",")})`;
    }
  }
  return "rgb(235,232,228)";
}

function construireRivieres() {
  const classes = [new Path2D(), new Path2D(), new Path2D()];
  for (const r of G.rivieres) {
    const c = r.bassin >= 50000 ? 2 : r.bassin >= 10000 ? 1 : 0;
    r.xy.forEach(([x, y], k) => (k ? classes[c].lineTo(x, y) : classes[c].moveTo(x, y)));
  }
  return classes;
}

// ---------------------------------------------------------------------------
// Vue : cadrage, zoom, déplacement
// ---------------------------------------------------------------------------
function dimensionner() {
  dpr = window.devicePixelRatio || 1;
  ecran.width = calque.width = Math.round(innerWidth * dpr);
  ecran.height = calque.height = Math.round(innerHeight * dpr);
}

function cadrer() {
  const haut = document.getElementById("barre").offsetHeight + 10;
  const bas = 20;
  const [x0, y0, x1, y1] = [95, 6020, 1245, 7115];
  const s = Math.min((innerWidth - 40) / (x1 - x0), (innerHeight - haut - bas) / (y1 - y0));
  vue = { s, tx: innerWidth / 2 - ((x0 + x1) / 2) * s, ty: haut + (innerHeight - haut - bas) / 2 + ((y0 + y1) / 2) * s };
}

function transformer(c) {
  c.setTransform(vue.s * dpr, 0, 0, -vue.s * dpr, vue.tx * dpr, vue.ty * dpr);
}

function versMonde(px, py) {
  return [(px - vue.tx) / vue.s, (vue.ty - py) / vue.s];
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------
function colorier() {
  // Coloration gloutonne : chaque département prend la première teinte qu'aucun voisin n'a encore, s'il en reste une
  const nb = R.nbLabels;
  const voisins = Array.from({ length: nb }, () => new Set());
  for (let k = 0; k < arcs.length; k++) {
    const a = arcCom[2 * k];
    const b = arcCom[2 * k + 1];
    if (b < 0) continue;
    for (const lab of [R.lab, R.croissance]) {
      if (lab[a] >= 0 && lab[b] >= 0 && lab[a] !== lab[b]) {
        voisins[lab[a]].add(lab[b]);
        voisins[lab[b]].add(lab[a]);
      }
    }
  }
  const coul = new Int32Array(nb).fill(-1);
  const ordreLab = Array.from({ length: nb }, (_, l) => l).sort((x, y) => voisins[y].size - voisins[x].size);
  for (const l of ordreLab) {
    const pris = new Set([...voisins[l]].map((v) => coul[v]));
    let c = l % PALETTE.length;
    for (let t = 0; t < PALETTE.length && pris.has(c); t++) c = (c + 1) % PALETTE.length;
    coul[l] = c;
  }
  couleurLabel = Array.from(coul, (c) => PALETTE[c]);
}

function remplir(complet) {
  // Peint les communes dans le calque : croissance jusqu'à tAnim, ou état final après nettoyage
  const fin = tAnim >= tMax;
  if (complet || fin) {
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    cctx.clearRect(0, 0, calque.width, calque.height);
    transformer(cctx);
    const relief = etat.fond === "relief";
    for (let i = 0; i < chemins.length; i++) {
      const l = fin ? R.lab[i] : R.temps[i] <= tAnim ? R.croissance[i] : -1;
      if (relief) {
        cctx.globalAlpha = 1;
        cctx.fillStyle = teinteAltitude(M.alt[i]);
        cctx.fill(chemins[i]);
        cctx.globalAlpha = l >= 0 ? 0.5 : 0;
      }
      cctx.fillStyle = cctx.strokeStyle = l >= 0 ? couleurLabel[l] : LIBRE;
      cctx.fill(chemins[i]);
      // un trait de la même couleur bouche les fentes claires entre communes voisines (grain dû à l'anticrénelage)
      cctx.lineWidth = 0.8 / vue.s;
      cctx.stroke(chemins[i]);
    }
    cctx.globalAlpha = 1;
    rempliJusqua = fin ? Infinity : tAnim;
    return;
  }
  // Animation : on ne peint que les communes atteintes depuis la dernière image
  transformer(cctx);
  const relief = etat.fond === "relief";
  for (const i of ordre) {
    const t = R.temps[i];
    if (t <= rempliJusqua) continue;
    if (t > tAnim) break;
    if (relief) {
      cctx.fillStyle = teinteAltitude(M.alt[i]);
      cctx.fill(chemins[i]);
      cctx.globalAlpha = 0.5;
    }
    cctx.fillStyle = cctx.strokeStyle = couleurLabel[R.croissance[i]];
    cctx.fill(chemins[i]);
    cctx.lineWidth = 0.8 / vue.s;
    cctx.stroke(chemins[i]);
    cctx.globalAlpha = 1;
  }
  rempliJusqua = tAnim;
}

function peindre(complet) {
  if (!R) return;
  if (complet || tAnim < rempliJusqua || (tAnim >= tMax && rempliJusqua !== Infinity)) remplir(true);
  else if (tAnim < tMax) remplir(false);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#eef1f4";
  ctx.fillRect(0, 0, ecran.width, ecran.height);
  ctx.drawImage(calque, 0, 0);
  transformer(ctx);
  const px = 1 / vue.s;
  const fin = tAnim >= tMax;
  // Limites communales, seulement quand on zoome assez pour les distinguer
  if (vue.s > 2.5) {
    ctx.strokeStyle = `rgba(60, 50, 40, ${Math.min((vue.s - 2.5) / 6, 0.22)})`;
    ctx.lineWidth = 0.6 * px;
    ctx.stroke(traitsCommunes);
  }
  if (etat.voirReseaux) {
    ctx.strokeStyle = "rgba(40, 100, 160, 0.8)";
    ctx.lineCap = "round";
    [0.7, 1.2, 1.9].forEach((w, c) => {
      ctx.lineWidth = w * px;
      ctx.stroke(traitsRivieres[c]);
    });
    if (etat.canaux) {
      ctx.strokeStyle = "#0b7a75";
      ctx.lineWidth = 2 * px;
      ctx.setLineDash([4 * px, 2 * px]);
      ctx.stroke(traitsReseaux.canaux);
      ctx.setLineDash([]);
    }
    if (etat.autoroutes) {
      ctx.strokeStyle = "rgba(190, 30, 30, 0.75)";
      ctx.lineWidth = 1.3 * px;
      ctx.stroke(traitsReseaux.autoroutes);
    }
  }
  // Limites des départements, ou front de croissance pendant l'animation
  if (fin) {
    ctx.strokeStyle = "#2f2a25";
    ctx.lineWidth = 1.1 * px;
    ctx.stroke(bordures(R.lab, false));
  } else {
    const atteint = (i) => R.temps[i] <= tAnim;
    ctx.strokeStyle = "rgba(47, 42, 37, 0.85)";
    ctx.lineWidth = 0.9 * px;
    ctx.stroke(bordures(R.croissance, false, (a, b) => atteint(a) && atteint(b)));
    ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
    ctx.lineWidth = 1.6 * px;
    ctx.stroke(bordures(null, false, (a, b) => atteint(a) !== atteint(b)));
  }
  if (etat.voirReel) {
    ctx.setLineDash([4 * px, 3 * px]);
    ctx.strokeStyle = "rgba(20, 18, 15, 0.7)";
    ctx.lineWidth = 0.8 * px;
    ctx.stroke(bordReel);
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = "#2f2a25";
  ctx.lineWidth = 1.3 * px;
  ctx.stroke(bordCote);
  // Provinces ou régions en fond : trait épais et nom au centre
  if (bordZones[etat.fond]) {
    ctx.strokeStyle = "rgba(120, 20, 20, 0.85)";
    const fin = etat.fond === "agricole" || etat.fond === "naturelle";
    ctx.lineWidth = (fin ? 1.1 : 2.2) * px;
    ctx.stroke(bordZones[etat.fond]);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `bold ${vue.s > 1.2 ? 13 : 11}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Les régions agricoles et naturelles, nombreuses, ne sont nommées qu'en zoomant
    const nommer = !fin || vue.s > 1.4;
    for (const [nom, x, y] of nommer ? centresZones[etat.fond] : []) {
      const X = x * vue.s + vue.tx;
      const Y = -y * vue.s + vue.ty;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.strokeText(nom, X, Y);
      ctx.fillStyle = "#7a1414";
      ctx.fillText(nom, X, Y);
    }
    ctx.textAlign = "left";
    transformer(ctx);
  }
  if (survol >= 0 && fin) {
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 2.4 * px;
    const l = R.lab[survol];
    ctx.stroke(bordures(R.lab, false, (a, b) => R.lab[a] === l || R.lab[b] === l));
  }
  if (etat.voirPoles) dessinerPoles();
}

function dessinerPoles() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const c = G.communes;
  const ecranXY = (i) => [c.x[i] * vue.s + vue.tx, -c.y[i] * vue.s + vue.ty];
  const z = Math.min(Math.max(vue.s / 0.6, 0.8), 2.2);
  for (const o of R.poles) {
    if (o.type !== "siege") continue;
    const [x, y] = ecranXY(o.noeud);
    ctx.fillStyle = "rgba(70, 90, 115, 0.55)";
    ctx.fillRect(x - 0.8 * z, y - 0.8 * z, 1.6 * z, 1.6 * z);
  }
  for (const o of R.poles) {
    if (o.type !== "sp" && o.type !== "force") continue;
    const [x, y] = ecranXY(o.noeud);
    ctx.beginPath();
    ctx.arc(x, y, 1.6 * z, 0, 7);
    ctx.fillStyle = o.type === "force" || o.force ? "#7b3fa0" : "#5d564d";
    ctx.fill();
  }
  ctx.font = `bold ${Math.round(9 + 1.5 * z)}px Arial, sans-serif`;
  ctx.textBaseline = "middle";
  const libelles = vue.s > 1.1;
  for (const o of R.poles) {
    if (o.type !== "pref" && o.type !== "nouvelle") continue;
    const [x, y] = ecranXY(o.noeud);
    if (o.type === "pref") {
      ctx.beginPath();
      ctx.arc(x, y, 2.6 * z, 0, 7);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = "#1d1a17";
      ctx.stroke();
    } else etoile(x, y, 5 * z);
    // Au-delà de 20 nouvelles préfectures, leurs noms n'apparaissent qu'en zoomant
    if (libelles || (o.type === "nouvelle" && R.nouvelles.length <= 20)) {
      const nom = c.nom[o.noeud];
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255, 253, 248, 0.9)";
      ctx.strokeText(nom, x + 5 * z, y);
      ctx.fillStyle = o.type === "nouvelle" ? "#9c2f1e" : "#1d1a17";
      ctx.fillText(nom, x + 5 * z, y);
    }
  }
}

function etoile(x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = (Math.PI / 5) * k - Math.PI / 2;
    const rr = k % 2 ? r * 0.45 : r;
    ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = "#c2412b";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Calcul, animation et bilan
// ---------------------------------------------------------------------------
// Trait et noms d'un découpage en fond
function fondZones(cle, z) {
  const somme = new Map();
  z.forEach((v, i) => {
    const a = somme.get(v) || [0, 0, 0];
    const w = G.communes.surface[i];
    somme.set(v, [a[0] + G.communes.x[i] * w, a[1] + G.communes.y[i] * w, a[2] + w]);
  });
  centresZones[cle] = [...somme].map(([v, a]) => [G.decoupages[cle][v], a[0] / a[2], a[1] / a[2]]);
  bordZones[cle] = bordures(z, false);
}

function relancer() {
  document.getElementById("calcul").style.display = "block";
  setTimeout(() => {
    R = M.calculer(etat, reglages);
    tMax = 0;
    for (const t of R.temps) if (t < Infinity && t > tMax) tMax = t;
    ordre = Array.from(R.temps.keys()).filter((i) => R.temps[i] < Infinity).sort((a, b) => R.temps[a] - R.temps[b]);
    colorier();
    bilan();
    document.getElementById("calcul").style.display = "none";
    jouer(0);
  }, 30);
}

// L'animation avance au rythme des communes atteintes, pas du temps de trajet (sinon tout se joue au début)
function tempsDe(frac) {
  return frac >= 1 ? Infinity : R.temps[ordre[Math.floor(frac * (ordre.length - 1))]];
}

function jouer(depuis) {
  cancelAnimationFrame(lecture);
  const debut = performance.now() - depuis * DUREE_ANIM;
  fracAnim = depuis;
  tAnim = tempsDe(depuis);
  rempliJusqua = -1;
  peindre(true);
  document.getElementById("lecture").textContent = "❚❚";
  const pas = (maintenant) => {
    fracAnim = Math.min(Math.max((maintenant - debut) / DUREE_ANIM, 0), 1);
    tAnim = tempsDe(fracAnim);
    majChrono();
    peindre(false);
    if (tAnim < Infinity) lecture = requestAnimationFrame(pas);
    else document.getElementById("lecture").textContent = "▶";
  };
  lecture = requestAnimationFrame(pas);
}

function arreter() {
  cancelAnimationFrame(lecture);
  lecture = null;
  document.getElementById("lecture").textContent = "▶";
}

function duree(km) {
  const m = Math.round(R.minutes(km));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

function majChrono() {
  const fin = tAnim >= tMax;
  document.getElementById("temps").value = fin ? 1000 : Math.round(fracAnim * 1000);
  document.getElementById("etiquette-temps").textContent = fin ? "après nettoyage" : duree(tAnim);
}

function bilan() {
  const s = Array.from(R.surfaces).filter((v) => v > 0).sort((a, b) => a - b);
  const f = (v) => Math.round(v).toLocaleString("fr-FR");
  const pct = (R.ecart * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  document.getElementById("chiffres").innerHTML = `
    <div><b>${R.actifs}</b><span>départements</span></div>
    <div><b>${pct} %</b><span>des communes changent de département</span></div>
    <div><b>${f(s[s.length >> 1])}</b><span>km², surface médiane</span></div>
    <div><b>${f(s[0])} à ${f(s[s.length - 1])}</b><span>km², plus petit et plus grand</span></div>`;
  const nom = G.communes.nom;
  document.getElementById("nouvelles").innerHTML = R.nouvelles.length ? `<em>${R.nouvelles.length} nouvelles préfectures :</em>` + R.nouvelles.slice(0, 12).map((o) => `<span>${nom[o.noeud]}</span>`).join("") + (R.nouvelles.length > 12 ? `<em>et ${R.nouvelles.length - 12} autres</em>` : "") : "";
  document.getElementById("journal").innerHTML = R.journal.map((j) => `<li>${j}</li>`).join("") + `<li>Calcul en ${Math.round(R.duree)} ms</li>`;
}

// ---------------------------------------------------------------------------
// Barre de paramètres
// ---------------------------------------------------------------------------
function construireBarre() {
  const zone = document.getElementById("groupes");
  for (const [titre, items] of GROUPES) {
    const g = document.createElement("div");
    g.className = "groupe";
    g.innerHTML = `<b>${titre}</b>`;
    let ligne = null;
    for (const [cle, libelle, options] of items) {
      if (!ligne || options) {
        ligne = document.createElement("div");
        ligne.className = "ligne";
        g.appendChild(ligne);
      }
      if (options) {
        if (libelle) ligne.insertAdjacentHTML("beforeend", `<i>${libelle}</i>`);
        const seg = document.createElement("div");
        seg.className = "seg";
        for (const [v, texte] of options) {
          const b = document.createElement("button");
          b.textContent = texte;
          b.dataset.cle = cle;
          b.dataset.v = JSON.stringify(v);
          b.onclick = () => changer(cle, v);
          seg.appendChild(b);
        }
        ligne.appendChild(seg);
        ligne = null;
      } else {
        const b = document.createElement("button");
        b.className = "bascule";
        b.textContent = libelle;
        b.dataset.cle = cle;
        b.onclick = () => changer(cle, !etat[cle]);
        ligne.appendChild(b);
      }
    }
    zone.appendChild(g);
  }
  const sc = document.getElementById("scenarios");
  SCENARIOS.forEach(([nom, p, regles]) => {
    const b = document.createElement("button");
    b.className = "pastille";
    b.textContent = nom;
    b.onclick = () => {
      Object.assign(etat, DEPART, p);
      etat.regles = regles.map(regleSuggeree);
      Object.assign(reglages, REGLAGES);
      majBarre();
      majPanneaux();
      relancer();
    };
    sc.appendChild(b);
  });
  // les paramètres détaillés sont repliés par défaut : on part des scénarios, la carte garde la place
  const bp = document.createElement("button");
  bp.className = "pastille";
  bp.id = "voir-parametres";
  bp.textContent = "Paramètres";
  bp.onclick = () => {
    const ouvert = document.body.classList.toggle("parametres");
    bp.classList.toggle("on", ouvert);
    window.dispatchEvent(new Event("resize"));
  };
  sc.appendChild(bp);
  for (const [nom, id] of [["Réglages fins", "reglages"], ["Communes", "communes"], ["Méthode", "apropos"]]) {
    const b = document.createElement("button");
    b.className = "pastille";
    b.textContent = nom;
    b.dataset.panneau = id;
    b.onclick = () => ouvrir(id);
    sc.appendChild(b);
  }
  construireReglages();
  construireCommunes();
  majBarre();
  legende();
}

function ouvrir(id) {
  for (const p of ["reglages", "communes", "apropos"]) {
    const el = document.getElementById(p);
    const montrer = p === id && el.style.display !== "block";
    el.style.display = montrer ? "block" : "none";
    el.style.top = document.getElementById("barre").offsetHeight + 10 + "px";
    document.querySelector(`[data-panneau="${p}"]`).classList.toggle("on", montrer);
  }
}

function majBarre() {
  document.querySelectorAll("[data-cle]").forEach((b) => {
    const v = etat[b.dataset.cle];
    b.classList.toggle("on", b.dataset.v !== undefined ? JSON.stringify(v) === b.dataset.v : !!v);
  });
  document.querySelectorAll("#scenarios .pastille").forEach((b, k) => {
    if (k >= SCENARIOS.length) return;
    const p = { ...DEPART, ...SCENARIOS[k][1] };
    const memes = JSON.stringify(SCENARIOS[k][2].map(regleSuggeree)) === JSON.stringify(etat.regles);
    b.classList.toggle("on", memes && Object.keys(DEPART).every((c) => p[c] === etat[c]));
  });
}

function changer(cle, v) {
  etat[cle] = v;
  majBarre();
  if (cle.startsWith("voir")) peindre(false);
  else if (cle === "fond") peindre(true);
  else relancer();
}

// ---------------------------------------------------------------------------
// Réglages fins : un curseur par coefficient
// ---------------------------------------------------------------------------
let attenteCalcul = null;
function construireReglages() {
  const zone = document.getElementById("reglages");
  zone.innerHTML = "<h3>Réglages fins</h3>";
  for (const [titre, liste] of CURSEURS) {
    zone.insertAdjacentHTML("beforeend", `<h4>${titre}</h4>`);
    for (const [cle, libelle, min, max, pas, unite] of liste) {
      const ligne = document.createElement("label");
      ligne.className = "curseur";
      ligne.innerHTML = `<span>${libelle}</span><input type="range" min="${min}" max="${max}" step="${pas}"><output></output><small>${unite}</small>`;
      const entree = ligne.querySelector("input");
      const sortie = ligne.querySelector("output");
      entree.dataset.reglage = cle;
      entree.oninput = () => {
        reglages[cle] = +entree.value;
        sortie.textContent = entree.value.replace(".", ",");
        clearTimeout(attenteCalcul);
        attenteCalcul = setTimeout(relancer, 250);
      };
      zone.appendChild(ligne);
    }
  }
  const reset = document.createElement("button");
  reset.className = "pastille";
  reset.textContent = "Valeurs de la discussion";
  reset.onclick = () => {
    Object.assign(reglages, REGLAGES);
    majPanneaux();
    relancer();
  };
  zone.appendChild(reset);
}

// ---------------------------------------------------------------------------
// Communes : recherche, règles à la main, suggestions
// ---------------------------------------------------------------------------
const ACTIONS = {
  remplace: "devient la préfecture de son département",
  nouvelle: "devient la préfecture d'un nouveau département",
  retirer: "perd son rôle de pôle (préfecture ou sous-préfecture)",
  sous: "devient sous-préfecture",
  rattacher: "est rattachée au département",
};
let selection = -1;

function sansAccents(t) {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function regleSuggeree(cle) {
  const [, , action, dep] = SUGGESTIONS.find((x) => x[0] === cle);
  return dep ? { c: G.cas[cle], action, cible: G.departements.code.indexOf(dep) } : { c: G.cas[cle], action };
}

function nomCommune(i) {
  return `${G.communes.nom[i]} (${G.departements.code[M.dep[i]]})`;
}

function construireCommunes() {
  const zone = document.getElementById("communes");
  const options = G.departements.code.map((c, d) => `<option value="${d}">${c} ${G.departements.nom[d]}</option>`).join("");
  zone.innerHTML = `<h3>Communes</h3>
    <p class="aide">Cherchez une commune, ou cliquez-la sur la carte, puis choisissez ce qu'elle devient.</p>
    <input id="recherche" type="search" placeholder="Nom de commune" autocomplete="off">
    <div id="resultats"></div>
    <div id="fiche"></div>
    <h4>Règles actives</h4><div id="regles"></div>
    <h4>Suggestions de la discussion</h4><div id="suggestions"></div>`;
  zone.dataset.options = options;
  const noms = G.communes.nom.map(sansAccents);
  document.getElementById("recherche").oninput = (e) => {
    const q = sansAccents(e.target.value.trim());
    const res = document.getElementById("resultats");
    if (q.length < 2) {
      res.innerHTML = "";
      return;
    }
    // Les communes dont le nom commence par la saisie d'abord, les plus peuplées en tête
    const pop = G.communes.pop;
    const debut = [];
    const dedans = [];
    for (let i = 0; i < noms.length; i++) {
      if (noms[i].startsWith(q)) debut.push(i);
      else if (noms[i].includes(q)) dedans.push(i);
    }
    const parPop = (x, y) => pop[y] - pop[x];
    const trouves = debut.sort(parPop).concat(dedans.sort(parPop)).slice(0, 8);
    res.innerHTML = trouves.map((i) => `<button data-i="${i}">${nomCommune(i)}</button>`).join("");
    res.querySelectorAll("button").forEach((b) => (b.onclick = () => choisir(+b.dataset.i)));
  };
  majPanneaux();
}

function choisir(i) {
  selection = i;
  ouvrirSiFerme("communes");
  document.getElementById("resultats").innerHTML = "";
  const fiche = document.getElementById("fiche");
  const pop = G.communes.pop[i].toLocaleString("fr-FR");
  fiche.innerHTML = `<b>${nomCommune(i)}</b><span>${pop} hab.</span>
    <button data-a="remplace">Préfecture de son département</button>
    <button data-a="nouvelle">Préfecture d'un nouveau département</button>
    <button data-a="sous">Sous-préfecture</button>
    <button data-a="retirer">Retirer son rôle de pôle</button>
    <div class="ligne"><button data-a="rattacher">Rattacher au département</button><select id="cible">${document.getElementById("communes").dataset.options}</select></div>`;
  fiche.querySelector("#cible").value = M.dep[i];
  fiche.querySelectorAll("[data-a]").forEach((b) => {
    b.onclick = () => {
      const action = b.dataset.a;
      const regle = action === "rattacher" ? { c: i, action, cible: +fiche.querySelector("#cible").value } : { c: i, action };
      etat.regles = etat.regles.filter((r) => r.c !== i).concat([regle]);
      majPanneaux();
      majBarre();
      relancer();
    };
  });
}

function ouvrirSiFerme(id) {
  if (document.getElementById(id).style.display !== "block") ouvrir(id);
}

function majPanneaux() {
  document.querySelectorAll("[data-reglage]").forEach((e) => {
    e.value = reglages[e.dataset.reglage];
    e.nextElementSibling.textContent = String(reglages[e.dataset.reglage]).replace(".", ",");
  });
  const liste = document.getElementById("regles");
  if (!liste) return;
  liste.innerHTML = etat.regles.length ? "" : "<p class=\"aide\">Aucune.</p>";
  etat.regles.forEach((r, k) => {
    const cible = r.action === "rattacher" ? ` ${G.departements.code[r.cible]} ${G.departements.nom[r.cible]}` : "";
    const ligne = document.createElement("div");
    ligne.className = "regle";
    ligne.innerHTML = `<span><b>${nomCommune(r.c)}</b> ${ACTIONS[r.action]}${cible}</span><button title="Supprimer">×</button>`;
    ligne.querySelector("button").onclick = () => {
      etat.regles.splice(k, 1);
      majPanneaux();
      majBarre();
      relancer();
    };
    liste.appendChild(ligne);
  });
  const sug = document.getElementById("suggestions");
  sug.innerHTML = "";
  for (const [cle, texte] of SUGGESTIONS) {
    const r = regleSuggeree(cle);
    const actif = etat.regles.some((x) => x.c === r.c && x.action === r.action);
    const b = document.createElement("button");
    b.className = "bascule" + (actif ? " on" : "");
    b.textContent = texte;
    b.onclick = () => {
      etat.regles = actif ? etat.regles.filter((x) => x.c !== r.c) : etat.regles.filter((x) => x.c !== r.c).concat([r]);
      majPanneaux();
      majBarre();
      relancer();
    };
    sug.appendChild(b);
  }
}

function legende() {
  document.getElementById("legende").innerHTML = `
    <span><svg width="12" height="12"><circle cx="6" cy="6" r="4" fill="#fff" stroke="#111" stroke-width="1.5"/></svg>préfecture</span>
    <span><svg width="14" height="14"><polygon points="7,1 8.6,5.3 13,5.5 9.6,8.3 10.8,12.6 7,10.1 3.2,12.6 4.4,8.3 1,5.5 5.4,5.3" fill="#c2412b"/></svg>nouvelle préfecture</span>
    <span><svg width="10" height="10"><circle cx="5" cy="5" r="3" fill="#555"/></svg>sous-préfecture</span>
    <span><svg width="10" height="10"><circle cx="5" cy="5" r="3" fill="#7b3fa0"/></svg>commune rattachée</span>
    <span><svg width="10" height="10"><rect x="3" y="3" width="4" height="4" fill="#465a73"/></svg>siège d'EPCI</span>
    <span><svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke="#be1e1e" stroke-width="2"/></svg>autoroute</span>
    <span><svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke="#0b7a75" stroke-width="2" stroke-dasharray="4 2"/></svg>canal</span>`;
}

// ---------------------------------------------------------------------------
// Interactions : zoom, déplacement, survol, chronologie
// ---------------------------------------------------------------------------
let glisse = null;
let differe = null;
ecran.addEventListener("wheel", (e) => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * 0.0015);
  const s = Math.min(Math.max(vue.s * f, 0.3), 40);
  const k = s / vue.s;
  vue = { s, tx: e.clientX - (e.clientX - vue.tx) * k, ty: e.clientY - (e.clientY - vue.ty) * k };
  apercu();
}, { passive: false });
ecran.addEventListener("mousedown", (e) => {
  glisse = { x: e.clientX, y: e.clientY, tx: vue.tx, ty: vue.ty };
  ecran.classList.add("glisse");
});
window.addEventListener("mouseup", (e) => {
  if (!glisse) return;
  // Un clic sans déplacement sélectionne la commune
  if (Math.hypot(e.clientX - glisse.x, e.clientY - glisse.y) < 4) {
    const [x, y] = versMonde(e.clientX, e.clientY);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const i = communeSous(x, y);
    if (i >= 0) choisir(i);
  }
  glisse = null;
  ecran.classList.remove("glisse");
  peindre(true);
});
window.addEventListener("mousemove", (e) => {
  if (glisse) {
    vue.tx = glisse.tx + e.clientX - glisse.x;
    vue.ty = glisse.ty + e.clientY - glisse.y;
    apercu();
    return;
  }
  if (e.target === ecran) infobulle(e);
});
ecran.addEventListener("mouseleave", () => {
  document.getElementById("bulle").style.display = "none";
  survol = -1;
});
ecran.addEventListener("dblclick", () => {
  cadrer();
  peindre(true);
});

// Pendant un zoom ou un déplacement, on redessine sans les remplissages coûteux, puis tout à l'arrêt
function apercu() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#eef1f4";
  ctx.fillRect(0, 0, ecran.width, ecran.height);
  transformer(ctx);
  ctx.strokeStyle = "#2f2a25";
  ctx.lineWidth = 1 / vue.s;
  ctx.stroke(bordCote);
  ctx.stroke(bordures(R.lab, false));
  clearTimeout(differe);
  if (!glisse) differe = setTimeout(() => peindre(true), 120);
}

function communeSous(x, y) {
  const liste = grille.get(Math.floor(x / 10) + ":" + Math.floor(y / 10)) || [];
  for (const i of liste) {
    if (x < boites[4 * i] || x > boites[4 * i + 2] || y < boites[4 * i + 1] || y > boites[4 * i + 3]) continue;
    if (ctx.isPointInPath(chemins[i], x, y)) return i;
  }
  return -1;
}

function infobulle(e) {
  const [x, y] = versMonde(e.clientX, e.clientY);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const i = communeSous(x, y);
  const bulle = document.getElementById("bulle");
  if (i < 0 || !R) {
    bulle.style.display = "none";
    if (survol >= 0) {
      survol = -1;
      peindre(false);
    }
    return;
  }
  const c = G.communes;
  const D = G.departements;
  const l = R.lab[i];
  const chef = R.chefDe[l];
  const nomDep = chef >= 0 ? `département de ${c.nom[chef]}` : `département ${l}`;
  const avant = `${D.nom[M.dep[i]]} (${D.code[M.dep[i]]})`;
  const pop = Math.round(R.pops[l]).toLocaleString("fr-FR");
  const surf = Math.round(R.surfaces[l]).toLocaleString("fr-FR");
  bulle.innerHTML = `<b>${c.nom[i]}</b>${nomDep}<br><span>${surf} km², ${pop} habitants</span><br><span>Avant : ${avant}</span>${R.temps[i] < Infinity ? "<br><span>Atteinte en " + duree(R.temps[i]) + "</span>" : ""}`;
  bulle.style.display = "block";
  bulle.style.left = Math.min(e.clientX + 14, innerWidth - 270) + "px";
  bulle.style.top = e.clientY + 14 + "px";
  if (survol !== i && (survol < 0 || R.lab[survol] !== l)) {
    survol = i;
    if (tAnim >= tMax) peindre(false);
  }
  survol = i;
}

document.getElementById("lecture").onclick = () => {
  if (lecture && tAnim < Infinity) arreter();
  else jouer(tAnim >= tMax ? 0 : fracAnim);
};
document.getElementById("temps").oninput = (e) => {
  arreter();
  fracAnim = +e.target.value / 1000;
  tAnim = tempsDe(fracAnim);
  majChrono();
  peindre(false);
};

charger().catch((e) => {
  document.getElementById("attente").textContent = "Impossible de charger les données : " + e.message;
  throw e;
});
