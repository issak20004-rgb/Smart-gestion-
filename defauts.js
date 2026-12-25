// Stock des pièces défectueuses
import { esc, apercuRapport, telechargerCsv } from "./impression.js";

const $ = (s) => document.querySelector(s);
const STATUTS = ["En attente", "Retournée au fournisseur", "Réparée", "Mise au rebut"];
let db, rafraichir, pieces = [], defauts = [], ouvert = null;

const dateFr = (d) => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

export async function chargerDefauts(listePieces) {
  pieces = listePieces;
  dessinerChoix();
  const { data, error } = await db.from("pieces_defectueuses").select("*")
    .order("created_at", { ascending: false }).limit(1000);
  $("#erreur-defauts").hidden = !error;
  if (error) {
    $("#erreur-defauts").textContent = "Lancez la mise à jour 6 dans Supabase. " + error.message;
    return;
  }
  defauts = data;
  dessiner();
}

function dessinerChoix() {
  const select = $("#def-piece"), choisi = select.value;
  const q = $("#def-recherche").value.trim().toLowerCase();
  const liste = pieces.filter((p) => !p.supprime_le && (p.id === choisi && !q ||
    [p.reference_interne, p.reference_oem, p.designation].join(" ").toLowerCase().includes(q)));
  select.innerHTML = `<option value="">Pièce hors catalogue</option>` + liste.map((p) =>
    `<option value="${p.id}">${esc(p.reference_interne)} · ${esc(p.designation)}</option>`).join("");
  select.value = liste.some((p) => p.id === choisi) ? choisi : q && liste.length === 1 ? liste[0].id : "";
  adapter();
}

// hors catalogue : on saisit le nom ; catalogue : on peut retirer du stock
function adapter() {
  const dansCatalogue = !!$("#def-piece").value;
  $("#def-bloc-nom").hidden = dansCatalogue;
  $("#def-nom").required = !dansCatalogue;
  $("#def-bloc-retirer").hidden = !dansCatalogue;
  if (!dansCatalogue) $("#def-retirer").checked = false;
}

function filtres() {
  const statut = $("#def-statut").value, q = $("#def-chercher").value.trim().toLowerCase();
  return defauts.filter((d) => (!statut || d.statut === statut) &&
    [d.reference, d.designation, d.defaut, d.immatriculation, d.or_numero, d.remis_par].join(" ").toLowerCase().includes(q));
}

function dessiner() {
  const enAttente = defauts.filter((d) => d.statut === "En attente").reduce((n, d) => n + d.quantite, 0);
  $("#def-total").textContent = `${enAttente} pièce(s) défectueuse(s) en attente.`;
  $("#liste-defauts").innerHTML = filtres().map((d) => `
    <button class="ligne ${d.statut === "En attente" ? "rupture" : "dormant"}" data-defaut="${d.id}">
      <span><strong>${esc(d.reference || "Hors catalogue")}</strong><br>${esc(d.designation)}
      <br><small>${dateFr(d.created_at)} · ${esc(d.statut)}</small></span>
      <span class="droite"><b>${d.quantite}</b><br><small>Détails ›</small></span></button>`).join("")
    || `<p class="secondaire">Aucune pièce défectueuse.</p>`;
}

async function enregistrer(e) {
  e.preventDefault();
  const bouton = e.submitter;
  bouton.disabled = true;
  const v = (id) => $(id).value;
  const { error } = await db.rpc("enregistrer_defaut", {
    p_piece_id: v("#def-piece") || null, p_designation: v("#def-nom"), p_quantite: Number(v("#def-quantite")),
    p_defaut: v("#def-defaut"), p_immatriculation: v("#def-immat"), p_or_numero: v("#def-or"),
    p_remis_par: v("#def-par"), p_emplacement: v("#def-emplacement"),
    p_retirer_du_stock: $("#def-retirer").checked });
  bouton.disabled = false;
  if (error) return alert(error.message);
  e.target.reset();
  adapter();
  await rafraichir();
  alert("Pièce défectueuse enregistrée.");
}

function ouvrir(d) {
  ouvert = d;
  const champs = [["Référence", d.reference || "Hors catalogue"], ["Désignation", d.designation],
    ["Quantité", d.quantite], ["Défaut", d.defaut], ["Date", dateFr(d.created_at)],
    ["Immatriculation", d.immatriculation], ["Numéro d'OR", d.or_numero], ["Remise par", d.remis_par],
    ["Rangée à", d.emplacement], ["Retirée du stock", d.retiree_du_stock ? "Oui" : "Non"]];
  $("#def-details").innerHTML = champs.filter(([, v]) => v).map(([k, v]) =>
    `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("");
  $("#def-nouveau-statut").value = d.statut;
  $("#dlg-defaut").showModal();
}

async function changerStatut() {
  const { error } = await db.from("pieces_defectueuses").update({ statut: $("#def-nouveau-statut").value }).eq("id", ouvert.id);
  if (error) return alert(error.message);
  $("#dlg-defaut").close();
  rafraichir();
}

async function supprimer() {
  if (!confirm("Supprimer cet enregistrement ?" + (ouvert.retiree_du_stock ? " Le stock ne sera pas remis." : ""))) return;
  const { error } = await db.from("pieces_defectueuses").delete().eq("id", ouvert.id);
  if (error) return alert(error.message);
  $("#dlg-defaut").close();
  rafraichir();
}

const COLONNES = ["Date", "Référence", "Désignation", "Qté", "Défaut", "Immatriculation", "OR", "Remise par", "Rangée à", "Statut"];
const tableau = () => filtres().map((d) => [dateFr(d.created_at), d.reference, d.designation, d.quantite,
  d.defaut, d.immatriculation, d.or_numero, d.remis_par, d.emplacement, d.statut]);

export function initDefauts(client, recharger) {
  db = client;
  rafraichir = recharger;
  const sur = (s, ev, f) => $(s).addEventListener(ev, f);
  $("#def-statut").innerHTML = `<option value="">Tous les statuts</option>` + STATUTS.map((s) => `<option>${s}</option>`).join("");
  $("#def-nouveau-statut").innerHTML = STATUTS.map((s) => `<option>${s}</option>`).join("");
  sur("#form-defaut", "submit", enregistrer);
  sur("#def-recherche", "input", dessinerChoix);
  sur("#def-piece", "change", adapter);
  sur("#def-statut", "change", dessiner);
  sur("#def-chercher", "input", dessiner);
  sur("#liste-defauts", "click", (e) => {
    const b = e.target.closest("[data-defaut]");
    if (b) ouvrir(defauts.find((d) => d.id === b.dataset.defaut));
  });
  sur("#btn-def-statut", "click", changerStatut);
  sur("#btn-def-supprimer", "click", supprimer);
  sur("#btn-def-csv", "click", () => telechargerCsv("smart-gestion-defectueuses.csv",
    [["Smart gestion : pièces défectueuses"], COLONNES, ...tableau()]));
  sur("#btn-def-pdf", "click", () => apercuRapport(`<article class="p-rapport">
    <header class="p-entete"><img src="./assets/logo-mono.svg" alt="">
    <div><strong>SMART GESTION</strong><span>Pièces défectueuses</span></div>
    <small>Imprimé le<br>${dateFr(Date.now())}</small></header>
    <table><thead><tr>${COLONNES.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
    <tbody>${tableau().map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>
    <footer class="p-pied">Smart gestion • Stock &amp; Atelier • Document A4</footer></article>`));
}
