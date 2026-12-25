// Inventaire, exports CSV / PDF et journal d'audit
import { esc, apercuRapport, telechargerCsv } from "./impression.js";

const $ = (s) => document.querySelector(s);
let db, rafraichir, pieces = [], inventaires = [], ouvert = null, lignes = new Map();
let enregistrements = Promise.resolve();   // les saisies sont enregistrées l'une après l'autre

const trouver = (id) => pieces.find((p) => p.id === id) || {};
const dateFr = (d) => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const signe = (n) => (n > 0 ? "+" + n : String(n));

async function paquets(requete) {
  let tout = [];
  for (let debut = 0; ; debut += 1000) {
    const { data, error } = await requete().range(debut, debut + 999);
    if (error) throw new Error(error.message);
    tout = tout.concat(data);
    if (data.length < 1000) return tout;
  }
}

export async function chargerRapports(listePieces) {
  pieces = listePieces;
  const { data, error } = await db.from("inventaires").select("*").order("created_at", { ascending: false }).limit(30);
  if (error) throw new Error(error.message);
  inventaires = data;
  dessinerInventaires();
}

// ---------- Inventaire ----------
function dessinerInventaires() {
  $("#liste-inventaires").innerHTML = inventaires.map((i) => `<button class="ligne" data-inventaire="${i.id}">
    <span><strong>${esc(i.libelle)}</strong><br><small>${dateFr(i.created_at)}</small></span>
    <small>${i.statut === "VALIDE" ? "Validé" : "En cours"}</small></button>`).join("")
    || `<p class="secondaire">Aucun inventaire.</p>`;
}

async function creerInventaire(e) {
  e.preventDefault();
  const { data, error } = await db.from("inventaires").insert({ libelle: $("#inv-libelle").value.trim() }).select().single();
  if (error) return alert(error.message);
  e.target.reset();
  await rafraichir();
  ouvrirInventaire(data);
}

async function ouvrirInventaire(inventaire) {
  try {
    const data = await paquets(() => db.from("inventaire_lignes").select("*")
      .eq("inventaire_id", inventaire.id).order("id"));
    lignes = new Map(data.map((l) => [l.piece_id, l]));
  } catch (err) { return alert(err.message); }
  ouvert = inventaire;
  const valide = inventaire.statut === "VALIDE";
  $("#inv-titre").textContent = inventaire.libelle + (valide ? " (validé)" : "");
  const rayons = [...new Set(pieces.filter((p) => p.actif).map((p) => p.emplacement || ""))].sort();
  $("#inv-rayon").innerHTML = `<option value="*">Tous les rayons</option>` + rayons.map((r) =>
    `<option value="${esc(r)}">${esc(r || "Sans emplacement")}</option>`).join("");
  $("#inv-recherche").value = "";
  $("#btn-inv-valider").hidden = $("#btn-inv-supprimer").hidden = valide;
  dessinerLignes();
  $("#inventaire-ouvert").hidden = false;
  $("#inventaire-ouvert").scrollIntoView();
}

const texteEcart = (l) => !l || l.ecart === null ? "Non compté"
  : `Théorique ${l.quantite_theorique} · Écart ${signe(l.ecart)}`;

function dessinerLignes() {
  const rayon = $("#inv-rayon").value, q = $("#inv-recherche").value.trim().toLowerCase();
  const valide = ouvert.statut === "VALIDE";
  const liste = pieces.filter((p) => (valide ? lignes.has(p.id) : p.actif)
    && (rayon === "*" || (p.emplacement || "") === rayon)
    && `${p.reference_interne} ${p.designation}`.toLowerCase().includes(q));
  $("#inv-lignes").innerHTML = liste.slice(0, 100).map((p) => {
    const l = lignes.get(p.id);
    return `<div class="ligne ${l?.ecart ? "alerte" : ""}"><span><strong>${esc(p.reference_interne)}</strong>
      <br><small>${esc(p.designation)} · ${esc(p.emplacement)}</small><br><small class="ecart">${texteEcart(l)}</small></span>
      <input class="comptage" type="number" min="0" step="1" inputmode="numeric" data-compter="${p.id}"
      aria-label="Quantité physique ${esc(p.reference_interne)}" value="${l?.quantite_physique ?? ""}" ${valide ? "disabled" : ""}></div>`;
  }).join("") + (liste.length > 100 ? `<p class="secondaire">100 pièces affichées : filtrez par rayon.</p>` : "");
}

function compter(champ) {
  const piece_id = champ.dataset.compter, valeur = champ.value.trim(), inventaire_id = ouvert.id;
  if (valeur !== "" && !/^\d+$/.test(valeur)) { champ.value = ""; return alert("Entrez un nombre entier positif."); }
  enregistrements = enregistrements.then(async () => {
    const requete = valeur === ""
      ? db.from("inventaire_lignes").delete().eq("inventaire_id", inventaire_id).eq("piece_id", piece_id)
      : db.from("inventaire_lignes").upsert({ inventaire_id, piece_id, quantite_physique: Number(valeur) },
          { onConflict: "inventaire_id,piece_id" }).select().single();
    const { data, error } = await requete;
    if (error) return alert("Saisie non enregistrée : " + error.message);
    if (valeur === "") lignes.delete(piece_id); else lignes.set(piece_id, data);
    const bloc = champ.closest(".ligne");
    bloc.querySelector(".ecart").textContent = texteEcart(lignes.get(piece_id));
    bloc.classList.toggle("alerte", !!lignes.get(piece_id)?.ecart);
  }).catch((err) => alert("Saisie non enregistrée : " + err.message));
}

function fermerInventaire() {
  ouvert = null;
  $("#inventaire-ouvert").hidden = true;
}

async function validerInventaire() {
  await enregistrements;
  const ecarts = [...lignes.values()].filter((l) => l.ecart).length;
  if (!confirm(`Valider l'inventaire ? ${lignes.size} pièce(s) comptée(s), ${ecarts} écart(s). Action définitive.`)) return;
  const { data, error } = await db.rpc("valider_inventaire", { p_inventaire_id: ouvert.id });
  if (error) return alert(error.message);
  fermerInventaire();
  await rafraichir();
  alert(`Inventaire validé : ${data} stock(s) corrigé(s).`);
}

async function supprimerInventaire() {
  if (!confirm("Supprimer ce brouillon d'inventaire ?")) return;
  await enregistrements;
  const { error } = await db.from("inventaires").delete().eq("id", ouvert.id);
  if (error) return alert(error.message);
  fermerInventaire();
  rafraichir();
}

// ---------- Rapports ----------
async function mouvementsPeriode() {
  const du = $("#rap-du").value, au = $("#rap-au").value;
  if (!du || !au || du > au) throw new Error("Choisissez une période valide.");
  return paquets(() => db.from("mouvements_stock").select("*")
    .gte("created_at", new Date(du + "T00:00:00").toISOString())
    .lte("created_at", new Date(au + "T23:59:59.999").toISOString())
    .order("created_at").order("id"));
}

// Chaque rapport renvoie un titre, des colonnes et des lignes (servent au CSV et au PDF)
const RAPPORTS = {
  stock: async () => ({
    titre: "État des stocks",
    colonnes: ["Référence", "Réf. OEM", "Désignation", "Catégorie", "Emplacement", "Dispo", "Réservé", "Seuil", "État"],
    lignes: pieces.filter((p) => p.actif).map((p) => [p.reference_interne, p.reference_oem, p.designation,
      p.categorie, p.emplacement, p.quantite_disponible, p.quantite_reservee, p.seuil_minimum,
      p.quantite_disponible === 0 ? "Rupture" : p.quantite_disponible <= p.seuil_minimum ? "Alerte" : "OK"]),
  }),
  consommation: async () => {
    const cle = $("#rap-vehicule").value.trim().toUpperCase(), groupes = new Map();
    for (const m of await mouvementsPeriode()) {
      if (m.type !== "SORTIE" && m.type !== "RETOUR") continue;
      if (cle && !`${m.immatriculation} ${m.or_numero}`.toUpperCase().includes(cle)) continue;
      const id = JSON.stringify([m.immatriculation, m.or_numero, m.mecanicien_nom, m.piece_id]);
      const g = groupes.get(id) || { m, sorti: 0, retour: 0 };
      if (m.type === "SORTIE") g.sorti += m.quantite; else g.retour += m.quantite;
      groupes.set(id, g);
    }
    return {
      titre: "Consommation par véhicule / OR",
      colonnes: ["Immatriculation", "OR", "Destinataire", "Référence", "Désignation", "Sorti", "Retourné", "Consommé"],
      lignes: [...groupes.values()].map(({ m, sorti, retour }) => [m.immatriculation, m.or_numero, m.mecanicien_nom,
        trouver(m.piece_id).reference_interne, trouver(m.piece_id).designation, sorti, retour, sorti - retour])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1]))),
    };
  },
  mouvements: async () => ({
    titre: "Historique des mouvements",
    colonnes: ["Date", "Type", "Référence", "Qté", "OR", "Immatriculation", "Destinataire", "Lot", "Motif", "Explication"],
    lignes: (await mouvementsPeriode()).map((m) => [dateFr(m.created_at), m.type,
      trouver(m.piece_id).reference_interne, m.type === "AJUSTEMENT" ? signe(m.quantite) : m.quantite,
      m.or_numero, m.immatriculation, m.mecanicien_nom, m.lot_numero, m.motif, m.commentaire]),
  }),
  inventaire: async () => {
    await enregistrements;
    return {
      titre: "Inventaire : " + ouvert.libelle + (ouvert.statut === "VALIDE" ? "" : " (brouillon)"),
      colonnes: ["Référence", "Désignation", "Emplacement", "Théorique", "Physique", "Écart"],
      lignes: [...lignes.values()].map((l) => { const p = trouver(l.piece_id); return [p.reference_interne,
        p.designation, p.emplacement, l.quantite_theorique, l.quantite_physique, signe(l.ecart)]; })
        .sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
    };
  },
};

async function exporter(nom, format) {
  try {
    const r = await RAPPORTS[nom]();
    const periode = ["consommation", "mouvements"].includes(nom)
      ? `Du ${$("#rap-du").value.split("-").reverse().join("/")} au ${$("#rap-au").value.split("-").reverse().join("/")}` : "";
    if (format === "csv") {
      return telechargerCsv(`smart-gestion-${nom}.csv`,
        [["Smart gestion : " + r.titre], ...(periode ? [[periode]] : []), r.colonnes, ...r.lignes]);
    }
    apercuRapport(`<article class="p-rapport">
      <header class="p-entete"><img src="./assets/logo-mono.svg" alt="">
      <div><strong>SMART GESTION</strong><span>${esc(r.titre)}</span></div>
      <small>Imprimé le<br>${dateFr(Date.now())}</small></header>
      <p>${periode}</p>
      <table><thead><tr>${r.colonnes.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
      <tbody>${r.lignes.map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${r.colonnes.length}">Aucune donnée</td></tr>`}</tbody></table>
      <footer class="p-pied">Smart gestion • Stock &amp; Atelier • Document A4</footer></article>`);
  } catch (err) {
    alert("Export impossible : " + err.message);
  }
}

// ---------- Journal d'audit ----------
const ACTIONS = { AJUSTEMENT_STOCK: "Ajustement de stock", SUPPRESSION: "Suppression",
  REIMPRESSION: "Réimpression", ARCHIVAGE: "Archivage", REACTIVATION: "Réactivation", HISTORIQUE_SUPPRIME: "Historique supprimé" };

function detail(j) {
  const d = j.details_json || {};
  const nom = d.reference || d.reference_interne || d.nom || d.libelle || trouver(j.enregistrement_id).reference_interne || "";
  const suite = j.action === "AJUSTEMENT_STOCK" ? `${d.avant} → ${d.apres}${d.inventaire ? " (" + d.inventaire + ")" : ""}`
    : j.action === "HISTORIQUE_SUPPRIME" ? `${d.mouvements} mouvement(s) effacé(s)`
    : j.action === "REIMPRESSION" ? `${d.copies} copie(s), ${d.mode}` : j.table_cible;
  return `${nom} : ${suite}`;
}

async function chargerJournal() {
  const { data, error } = await db.from("journal_audit").select("*").order("created_at", { ascending: false }).limit(100);
  if (error) return alert(error.message);
  $("#liste-journal").innerHTML = data.map((j) => `<div class="ligne" ${j.table_cible === "pieces" ? `data-fiche="${j.enregistrement_id}"` : ""}><span>
    <strong>${ACTIONS[j.action] || esc(j.action)}</strong><br><small>${dateFr(j.created_at)} · ${esc(detail(j))}</small></span></div>`).join("")
    || `<p class="secondaire">Journal vide.</p>`;
}

async function exporterJournal() {
  try {
    const tout = await paquets(() => db.from("journal_audit").select("*").order("created_at", { ascending: false }).order("id"));
    telechargerCsv("smart-gestion-journal.csv", [["Smart gestion : journal d'audit"], ["Date", "Action", "Détail"],
      ...tout.map((j) => [dateFr(j.created_at), ACTIONS[j.action] || j.action, detail(j)])]);
  } catch (err) { alert(err.message); }
}

export function initRapports(client, recharger) {
  db = client;
  rafraichir = recharger;
  const sur = (s, ev, f) => $(s).addEventListener(ev, f);
  const jour = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  $("#rap-au").value = jour(new Date());
  $("#rap-du").value = jour(new Date(Date.now() - 30 * 86400000));
  sur("#form-inventaire", "submit", creerInventaire);
  sur("#liste-inventaires", "click", (e) => {
    const b = e.target.closest("[data-inventaire]");
    if (b) ouvrirInventaire(inventaires.find((i) => i.id === b.dataset.inventaire));
  });
  sur("#inv-rayon", "change", dessinerLignes);
  sur("#inv-recherche", "input", dessinerLignes);
  sur("#inv-lignes", "change", (e) => { if (e.target.dataset.compter) compter(e.target); });
  sur("#btn-inv-valider", "click", validerInventaire);
  sur("#btn-inv-supprimer", "click", supprimerInventaire);
  sur("#btn-inv-fermer", "click", fermerInventaire);
  document.querySelectorAll("[data-rapport]").forEach((b) =>
    b.addEventListener("click", () => exporter(b.dataset.rapport, b.dataset.format)));
  sur("#details-journal", "toggle", (e) => { if (e.target.open) chargerJournal(); });
  sur("#btn-journal-csv", "click", exporterJournal);
}
