// Stock temps réel, bon d'entrée, fournisseurs, liste de courses
import { initImpression, demanderImpression, esc, telechargerCsv } from "./impression.js";
import { initRapports, chargerRapports } from "./rapports.js";
import { initHistorique, chargerHistorique } from "./historique.js";
import { initDefauts, chargerDefauts } from "./defauts.js";
import { initPlanche, chargerPlanche, ajouterPlanche, demanderAjout } from "./planche.js";
import { initAtelier, chargerAtelier } from "./atelier.js";

const $ = (s) => document.querySelector(s);
let db, canal, minuterie, apresCreation;
let pieces = [], fournisseurs = [], entrees = [];
let filtre = "tous", enEdition = null, fournEnEdition = null, derniere = null;

const etat = (p) => p.quantite_disponible === 0 ? "rupture"
  : p.quantite_disponible <= p.seuil_minimum ? "alerte" : "ok";
const LIBELLE = { ok: "En stock", alerte: "Alerte", rupture: "Rupture" };
const trouver = (id) => pieces.find((p) => p.id === id);

async function toutLire(table, ordre) {
  let lignes = [];
  for (let debut = 0; ; debut += 1000) {
    const { data, error } = await db.from(table).select("*").order(ordre).range(debut, debut + 999);
    if (error) throw new Error(error.message);
    lignes = lignes.concat(data);
    if (data.length < 1000) return lignes;
  }
}

export async function recharger() {
  try {
    const [p, f, e] = await Promise.all([
      toutLire("pieces", "reference_interne"),
      toutLire("fournisseurs", "nom"),
      db.from("mouvements_stock").select("*, fournisseurs(nom)").eq("type", "ENTREE")
        .order("created_at", { ascending: false }).limit(20),
    ]);
    if (e.error) throw new Error(e.error.message);
    // une pièce supprimée n'est plus active (son historique reste consultable)
    pieces = p.map((x) => (x.supprime_le ? { ...x, actif: false } : x));
    fournisseurs = f.filter((x) => !x.supprime_le); entrees = e.data;
    $("#erreur-base").hidden = true;
    dessinerStock(); dessinerEntree(); dessinerFournisseurs(); dessinerCourses();
    await chargerAtelier(pieces);
    await chargerRapports(pieces);
    await chargerHistorique(pieces);
    await chargerPlanche(pieces);
    await chargerDefauts(pieces);
  } catch (err) {
    $("#erreur-base").textContent = "Base inaccessible : " + err.message;
    $("#erreur-base").hidden = false;
  }
}

// ---------- Stock ----------
function dessinerStock() {
  const q = $("#recherche").value.trim().toLowerCase();
  const liste = pieces.filter((p) =>
    (filtre === "archive" ? !p.actif && !p.supprime_le : p.actif && (filtre === "tous" || etat(p) === filtre
      || (filtre === "alerte" && etat(p) === "rupture"))) &&
    [p.reference_interne, p.reference_oem, p.designation, p.categorie, p.emplacement]
      .join(" ").toLowerCase().includes(q));
  $("#liste-pieces").innerHTML = liste.slice(0, 200).map((p) => `
    <button class="ligne ${etat(p)}" data-piece="${p.id}">
      <span><strong>${esc(p.reference_interne)}</strong><br>${esc(p.designation)}
      <br><small>${esc(p.emplacement || "Sans emplacement")}</small></span>
      <span class="droite"><b>${p.quantite_disponible}</b><br><em>${p.actif ? LIBELLE[etat(p)] : "Archivée"}</em></span>
    </button>`).join("") || `<p class="secondaire">Aucune pièce.</p>`;
}

function ouvrirPiece(p = null) {
  enEdition = p;
  const f = $("#form-piece");
  f.reset();
  $("#titre-piece").textContent = p ? p.reference_interne : "Nouvelle pièce";
  if (p) for (const champ of f.elements) if (champ.name) champ.value = p[champ.name] ?? "";
  $("#infos-piece").textContent = p
    ? `Code-barres : ${p.code_barre} · Étiquettes imprimées : ${p.nb_etiquettes_imprimees}` : "";
  $("#actions-piece").hidden = !p;
  $("#btn-voir-piece").hidden = !p;
  $("#btn-planche-piece").hidden = !p || !!p.supprime_le;
  if (p) $("#btn-voir-piece").dataset.fiche = p.id;
  $("#btn-archiver").textContent = p && !p.actif ? "Réactiver" : "Archiver";
  verifierDoublon();
  $("#dlg-piece").showModal();
}

function verifierDoublon() {
  const ref = $("#form-piece").elements.reference_interne.value.trim().toUpperCase();
  const double = pieces.some((p) => p.reference_interne === ref && !p.supprime_le && p.id !== enEdition?.id);
  $("#doublon").hidden = !double;
  return double;
}

async function enregistrerPiece(e) {
  e.preventDefault();
  if (verifierDoublon()) return;
  const valeurs = {};
  for (const champ of $("#form-piece").elements) {
    if (!champ.name) continue;
    const v = champ.type === "number" ? Number(champ.value) : champ.value.trim();
    // en modification, n'envoyer que ce qui a changé (évite d'écraser un autre appareil)
    if (!enEdition || String(v) !== String(enEdition[champ.name] ?? "")) valeurs[champ.name] = v;
  }
  if (valeurs.reference_interne) valeurs.reference_interne = valeurs.reference_interne.toUpperCase();
  if (enEdition && !Object.keys(valeurs).length) return $("#dlg-piece").close();
  const requete = enEdition
    ? db.from("pieces").update(valeurs).eq("id", enEdition.id)
    : db.from("pieces").insert(valeurs);
  const { data, error } = await requete.select().single();
  if (error) {
    return alert(error.code === "23505" ? "Cette référence interne existe déjà."
      : error.code === "23514" ? "Vérifiez la saisie : référence sans accents, quantités positives."
      : error.message);
  }
  $("#dlg-piece").close();
  await recharger();
  if (!enEdition) {
    // nouvelle pièce : son étiquette rejoint la planche, sans s'imprimer
    await ajouterPlanche(data.id);
    alert("Pièce enregistrée. Son étiquette est sur la planche.");
  }
  apresCreation?.(data);
  apresCreation = null;
}

async function archiver() {
  const { error } = await db.from("pieces").update({ actif: !enEdition.actif }).eq("id", enEdition.id);
  if (error) return alert(error.message);
  $("#dlg-piece").close();
  recharger();
}

async function supprimer() {
  const reste = enEdition.quantite_disponible;
  if (!confirm(`Supprimer ${enEdition.reference_interne} ?${reste ? ` Il en reste ${reste} en stock.` : ""} L'historique sera conservé.`)) return;
  const { error } = await db.rpc("supprimer_piece", { p_piece_id: enEdition.id });
  if (error) return alert(error.message);
  $("#dlg-piece").close();
  recharger();
}

// ---------- Bon d'entrée ----------
function options(select, liste, vide, texte) {
  const choisi = select.value;
  select.innerHTML = `<option value="">${vide}</option>` +
    liste.map((x) => `<option value="${x.id}">${esc(texte(x))}</option>`).join("");
  select.value = liste.some((x) => x.id === choisi) ? choisi : "";
}

function dessinerEntree() {
  const q = $("#entree-recherche").value.trim().toLowerCase();
  const actives = pieces.filter((p) => p.actif &&
    [p.reference_interne, p.reference_oem, p.designation].join(" ").toLowerCase().includes(q));
  options($("#entree-piece"), actives, `Choisir une pièce (${actives.length})`,
    (p) => `${p.reference_interne} · ${p.designation}`);
  if (q && actives.length === 1) $("#entree-piece").value = actives[0].id;
  options($("#entree-fournisseur"), fournisseurs, "Sans fournisseur", (f) => f.nom);
  $("#historique-entrees").innerHTML = entrees.map((m) => {
    const p = trouver(m.piece_id);
    return `<div class="ligne" data-mvt="${m.id}"><span><strong>${esc(p?.reference_interne)}</strong> × ${m.quantite}
      <br><small>${new Date(m.created_at).toLocaleDateString("fr-FR")} · ${esc(m.fournisseurs?.nom || "Sans fournisseur")}
      ${m.lot_numero ? "· Lot " + esc(m.lot_numero) : ""} ${m.or_numero ? "· OR " + esc(m.or_numero) : ""} ${m.immatriculation ? "· " + esc(m.immatriculation) : ""}</small></span>
      <button class="btn btn-secondaire petit" data-reimprimer="${m.id}">Réimprimer</button></div>`;
  }).join("") || `<p class="secondaire">Aucune entrée.</p>`;
}

async function validerEntree(e) {
  e.preventDefault();
  const bouton = e.submitter;
  bouton.disabled = true;   // évite un double enregistrement
  const { data, error } = await db.rpc("enregistrer_entree", {
    p_piece_id: $("#entree-piece").value,
    p_quantite: Number($("#entree-quantite").value),
    p_lot_numero: $("#entree-lot").value,
    p_fournisseur_id: $("#entree-fournisseur").value || null,
    p_immatriculation: $("#entree-immat").value,
    p_or_numero: $("#entree-or").value,
  });
  bouton.disabled = false;
  if (error) return alert(error.message);
  derniere = data;
  e.target.reset();
  await recharger();
  $("#texte-succes").textContent =
    `✅ ${data.quantite} × ${trouver(data.piece_id)?.reference_interne} reçu(s).`;
  $("#succes-entree").hidden = false;
}

// ---------- Fournisseurs ----------
function dessinerFournisseurs() {
  $("#liste-fournisseurs").innerHTML = fournisseurs.map((f) => `
    <button class="ligne" data-fournisseur="${f.id}"><span><strong>${esc(f.nom)}</strong>
    <br><small>${esc(f.telephone)} ${esc(f.specialite)}</small></span>
    <span class="droite"><small>${f.delai_jours} j</small></span></button>`).join("")
    || `<p class="secondaire">Aucun fournisseur.</p>`;
}

function ouvrirFournisseur(f = null) {
  fournEnEdition = f;
  const form = $("#form-fournisseur");
  form.reset();
  if (f) for (const c of form.elements) if (c.name) c.value = f[c.name] ?? "";
  $("#btn-suppr-fournisseur").hidden = !f;
  $("#dlg-fournisseur").showModal();
}

async function enregistrerFournisseur(e) {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  v.delai_jours = Number(v.delai_jours || 0);
  const { data, error } = await (fournEnEdition
    ? db.from("fournisseurs").update(v).eq("id", fournEnEdition.id)
    : db.from("fournisseurs").insert(v)).select().single();
  if (error) return alert(error.message);
  $("#dlg-fournisseur").close();
  await recharger();
  if (!fournEnEdition) $("#entree-fournisseur").value = data.id;
}

async function supprimerFournisseur() {
  if (!confirm("Supprimer ce fournisseur ?")) return;
  const { error } = await db.rpc("supprimer_fournisseur", { p_fournisseur_id: fournEnEdition.id });
  if (error) return alert(error.message);
  $("#dlg-fournisseur").close();
  recharger();
}

// ---------- Liste de courses ----------
const aCommander = () => pieces.filter((p) => p.actif && etat(p) !== "ok");

function dessinerCourses() {
  $("#liste-courses").innerHTML = aCommander().map((p) => `<div class="ligne ${etat(p)}">
    <span><strong>${esc(p.reference_interne)}</strong> ${esc(p.designation)}</span>
    <span class="droite"><small>${p.quantite_disponible} / seuil ${p.seuil_minimum}</small></span></div>`).join("")
    || `<p class="secondaire">Rien à commander.</p>`;
}

function partagerWhatsApp() {
  const texte = ["*Smart gestion* : liste de courses", ...aCommander().map((p) =>
    `• ${p.reference_interne} ${p.designation}${p.reference_oem ? " (OEM " + p.reference_oem + ")" : ""} : reste ${p.quantite_disponible}, seuil ${p.seuil_minimum}`)].join("\n");
  window.open("https://wa.me/?text=" + encodeURIComponent(texte), "_blank");
}

function exporterCsv() {
  telechargerCsv("smart-gestion-courses.csv", [["Smart gestion : liste de courses"],
    ["Référence", "Référence OEM", "Désignation", "Disponible", "Seuil"],
    ...aCommander().map((p) => [p.reference_interne, p.reference_oem, p.designation,
      p.quantite_disponible, p.seuil_minimum])]);
}

// ---------- Démarrage ----------
export function initStock(client) {
  db = client;
  initImpression(db);
  initAtelier(db, recharger);
  initRapports(db, recharger);
  initHistorique(db, recharger);
  initPlanche(db);
  initDefauts(db, recharger);
  const clic = (s, f) => $(s).addEventListener("click", f);
  $("#recherche").addEventListener("input", dessinerStock);
  clic("#filtres", (e) => {
    if (!e.target.dataset.filtre) return;
    filtre = e.target.dataset.filtre;
    document.querySelectorAll("[data-filtre]").forEach((b) => b.classList.toggle("actif", b === e.target));
    dessinerStock();
  });
  clic("#btn-nouvelle-piece", () => { apresCreation = null; ouvrirPiece(); });
  clic("#liste-pieces", (e) => {
    const b = e.target.closest("[data-piece]");
    if (b) ouvrirPiece(trouver(b.dataset.piece));
  });
  $("#form-piece").addEventListener("submit", enregistrerPiece);
  $("#form-piece").elements.reference_interne.addEventListener("input", verifierDoublon);
  clic("#btn-archiver", archiver);
  clic("#btn-supprimer", supprimer);
  clic("#btn-reimprimer-piece", () => { $("#dlg-piece").close(); demanderImpression(enEdition); });

  $("#entree-recherche").addEventListener("input", dessinerEntree);
  $("#form-entree").addEventListener("submit", validerEntree);
  clic("#btn-entree-nouvelle", () => {
    apresCreation = (p) => { $("#entree-recherche").value = ""; dessinerEntree(); $("#entree-piece").value = p.id; };
    ouvrirPiece();
  });
  clic("#btn-planche-piece", () => { $("#dlg-piece").close(); demanderAjout(enEdition.id); });
  clic("#btn-planche-entree", () => demanderAjout(derniere.piece_id, derniere.id, Math.min(derniere.quantite, 100)));
  clic("#btn-imprimer-entree", () => demanderImpression(trouver(derniere.piece_id), derniere));
  clic("#historique-entrees", (e) => {
    const m = entrees.find((x) => x.id === e.target.dataset.reimprimer);
    if (m) demanderImpression(trouver(m.piece_id), m);
  });

  clic("#btn-nouveau-fournisseur", () => ouvrirFournisseur());
  clic("#btn-entree-fournisseur", () => ouvrirFournisseur());
  clic("#liste-fournisseurs", (e) => {
    const b = e.target.closest("[data-fournisseur]");
    if (b) ouvrirFournisseur(fournisseurs.find((f) => f.id === b.dataset.fournisseur));
  });
  $("#form-fournisseur").addEventListener("submit", enregistrerFournisseur);
  clic("#btn-suppr-fournisseur", supprimerFournisseur);
  clic("#btn-whatsapp", partagerWhatsApp);
  clic("#btn-csv", exporterCsv);
  document.querySelectorAll("[data-fermer]").forEach((b) =>
    b.addEventListener("click", () => b.closest("dialog").close()));
  // au retour sur l'application, on relit la base
  document.addEventListener("visibilitychange", () => { if (!document.hidden && canal) recharger(); });
}

export function demarrerStock() {
  recharger();
  const plusTard = () => { clearTimeout(minuterie); minuterie = setTimeout(recharger, 300); };
  canal = db.channel("stock");
  ["pieces", "mouvements_stock", "fournisseurs", "parametres", "inventaires", "pieces_defectueuses"].forEach((table) =>
    canal.on("postgres_changes", { event: "*", schema: "public", table }, plusTard));
  canal.subscribe();
}

export function arreterStock() {
  if (canal) db.removeChannel(canal);
  canal = null;
  pieces = []; fournisseurs = []; entrees = [];
}
