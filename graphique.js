// Graphique en barres des entrées, sorties et retours (en nombre de pièces)
const SERIES = [["ENTREE", "Entrées"], ["SORTIE", "Sorties"], ["RETOUR", "Retours"]];
const court = (d) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });

export const VUES = {
  jours: { nom: "7 jours", nombre: 7, unite: "jour" },
  semaines: { nom: "8 semaines", nombre: 8, unite: "semaine" },
  mois: { nom: "12 mois", nombre: 12, unite: "mois" },
};

// date de début de la période n° i (0 = la plus ancienne)
function borne(unite, nombre, i) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const recul = nombre - 1 - i;
  if (unite === "mois") { d.setDate(1); d.setMonth(d.getMonth() - recul); }
  else d.setDate(d.getDate() - (unite === "semaine" ? recul * 7 + 6 : recul));
  return d;
}

function periodes(vue, mouvements) {
  const { nombre, unite } = VUES[vue];
  return Array.from({ length: nombre }, (_, i) => {
    const debut = borne(unite, nombre, i), fin = borne(unite, nombre, i + 1);
    const p = { ENTREE: 0, SORTIE: 0, RETOUR: 0 };
    if (unite === "mois") {
      p.etiquette = debut.toLocaleDateString("fr-FR", { month: "short" }).slice(0, 4);
      p.titre = debut.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    } else {
      p.etiquette = court(debut);
      p.titre = unite === "semaine" ? `Du ${court(debut)} au ${court(new Date(fin - 1))}`
        : debut.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    }
    mouvements.forEach((m) => {
      const t = Date.parse(m.created_at);
      if (m.type in p && t >= debut && t < fin) p[m.type] += m.quantite;
    });
    return p;
  });
}

function svg(liste, choisie) {
  const max = Math.max(4, ...liste.flatMap((p) => SERIES.map(([cle]) => p[cle])));
  const L = 340, H = 170, BAS = 145, GAUCHE = 28, colonne = (L - GAUCHE) / liste.length;
  const largeur = (colonne - 5) / 3;
  const y = (n) => BAS - (n / max) * (BAS - 12);
  const reperes = [0, Math.round(max / 2), max].map((n) =>
    `<line x1="${GAUCHE}" x2="${L}" y1="${y(n)}" y2="${y(n)}" class="g-repere"/>
     <text x="${GAUCHE - 5}" y="${y(n) + 3}" text-anchor="end">${n}</text>`).join("");
  const colonnes = liste.map((p, i) => {
    const x = GAUCHE + i * colonne;
    return `<g data-periode="${i}">
      <rect x="${x}" y="0" width="${colonne}" height="${H}" class="g-zone ${i === choisie ? "choisie" : ""}"/>
      ${SERIES.map(([cle], j) => p[cle] ? `<rect x="${x + 2.5 + j * largeur}" y="${y(p[cle])}" width="${largeur - 0.6}"
        height="${BAS - y(p[cle])}" rx="1.5" class="g-${cle}"/>` : "").join("")}
      <text x="${x + colonne / 2}" y="${H - 8}" text-anchor="middle">${p.etiquette}</text></g>`;
  }).join("");
  return `<svg viewBox="0 0 ${L} ${H}" role="img" aria-label="Mouvements de pièces">${reperes}${colonnes}</svg>`;
}

// Crée un graphique dans "boite" ; renvoie une fonction pour mettre à jour les données
export function creerGraphique(boite, vues) {
  let vue = vues[0], choisie = null, mouvements = [];
  boite.classList.add("graphique");
  function dessiner() {
    const liste = periodes(vue, mouvements);
    if (choisie === null) choisie = liste.length - 1;
    const p = liste[choisie];
    boite.innerHTML = `<div class="filtres">${vues.map((v) =>
      `<button type="button" data-vue-graphe="${v}" class="${v === vue ? "actif" : ""}">${VUES[v].nom}</button>`).join("")}</div>
      ${svg(liste, choisie)}
      <p class="secondaire"><strong>${p.titre}</strong><br>${SERIES.map(([cle, nom]) =>
        `<span class="puce p-${cle}"></span>${nom} : ${p[cle]}`).join(" &nbsp; ")}</p>`;
  }
  boite.addEventListener("click", (e) => {
    const bouton = e.target.closest("[data-vue-graphe]"), g = e.target.closest("[data-periode]");
    if (bouton) { vue = bouton.dataset.vueGraphe; choisie = null; dessiner(); }
    else if (g) { choisie = Number(g.dataset.periode); dessiner(); }
  });
  return (nouveaux) => { mouvements = nouveaux; dessiner(); };
}

// Une ligne de barres par pièce ; toucher une pièce ouvre ses détails
export function creerGraphiquePieces(boite) {
  const DUREES = [[7, "7 jours"], [30, "30 jours"], [56, "8 semaines"]];
  let jours = 30, visibles = 8, recherche = "", pieces = [], mouvements = [];
  boite.classList.add("graphique");
  boite.innerHTML = `<div class="filtres"></div>
    <input type="search" placeholder="Chercher une pièce" aria-label="Chercher une pièce">
    <p class="secondaire">${SERIES.map(([cle, nom]) => `<span class="puce p-${cle}"></span>${nom}`).join(" &nbsp; ")}</p>
    <div class="liste"></div><button type="button" class="btn btn-secondaire" data-plus>Voir plus</button>`;
  const echapper = (v) => String(v ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function dessiner() {
    const debut = borne("jour", jours, 0);
    const totaux = new Map();
    mouvements.forEach((m) => {
      if (Date.parse(m.created_at) < debut) return;
      const t = totaux.get(m.piece_id) || { ENTREE: 0, SORTIE: 0, RETOUR: 0 };
      if (m.type in t) t[m.type] += m.quantite;
      totaux.set(m.piece_id, t);
    });
    const liste = pieces.filter((p) => p.actif &&
      `${p.reference_interne} ${p.designation}`.toLowerCase().includes(recherche))
      .map((p) => ({ p, t: totaux.get(p.id) || { ENTREE: 0, SORTIE: 0, RETOUR: 0 } }))
      .map((x) => ({ ...x, somme: x.t.ENTREE + x.t.SORTIE + x.t.RETOUR }))
      .sort((a, b) => b.somme - a.somme);
    const max = Math.max(1, ...liste.flatMap((x) => SERIES.map(([cle]) => x.t[cle])));
    boite.querySelector(".filtres").innerHTML = DUREES.map(([n, nom]) =>
      `<button type="button" data-jours="${n}" class="${n === jours ? "actif" : ""}">${nom}</button>`).join("");
    boite.querySelector(".liste").innerHTML = liste.slice(0, visibles).map(({ p, t }) =>
      `<button type="button" class="g-piece" data-fiche="${p.id}">
        <strong>${echapper(p.reference_interne)}</strong> <small>${echapper(p.designation)}</small>
        ${SERIES.map(([cle, nom]) => `<span class="g-rang" aria-label="${nom} : ${t[cle]}">
          <span class="g-piste"><i class="p-${cle}" style="width:${(t[cle] / max) * 100}%"></i></span><b>${t[cle]}</b></span>`).join("")}
      </button>`).join("") || `<p class="secondaire">Aucune pièce.</p>`;
    boite.querySelector("[data-plus]").hidden = liste.length <= visibles;
  }

  boite.addEventListener("click", (e) => {
    if (e.target.dataset.jours) { jours = Number(e.target.dataset.jours); dessiner(); }
    else if (e.target.closest("[data-plus]")) { visibles += 8; dessiner(); }
  });
  boite.querySelector("input").addEventListener("input", (e) => {
    recherche = e.target.value.trim().toLowerCase();
    visibles = 8;
    dessiner();
  });
  return (listePieces, liste) => { pieces = listePieces; mouvements = liste; dessiner(); };
}
