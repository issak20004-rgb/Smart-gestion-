// Sorties (anti-coulage), retours et tableau de bord
import { esc } from "./impression.js";
import { creerGraphique, creerGraphiquePieces } from "./graphique.js";

const $ = (s) => document.querySelector(s);
const JOUR = 86400000;
let majGraphique, majPieces, db, rafraichir, pieces = [], mouvements = [], sorties = [], retours = [];
let mecaniciens = [], joursRotation = 30, joursDormant = 90, retourSur = null;

const trouver = (id) => pieces.find((p) => p.id === id);
const dateFr = (d) => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const depuis = (jours) => new Date(Date.now() - jours * JOUR).toISOString();

// Supabase renvoie 1000 lignes au maximum : on lit par paquets
async function paquets(requete) {
  let lignes = [];
  for (let debut = 0; ; debut += 1000) {
    const { data, error } = await requete().range(debut, debut + 999);
    if (error) throw new Error(error.message);
    lignes = lignes.concat(data);
    if (data.length < 1000) return lignes;
  }
}
const mvts = () => db.from("mouvements_stock").select("*").order("created_at", { ascending: false }).order("id");

export async function chargerAtelier(listePieces) {
  pieces = listePieces;
  const { data: params, error } = await db.from("parametres").select("*");
  if (error) throw new Error(error.message);
  const lire = (cle, defaut) => params.find((p) => p.cle === cle)?.valeur ?? defaut;
  mecaniciens = lire("mecaniciens", []);
  joursRotation = Number(lire("jours_rotation", 30));
  joursDormant = Number(lire("jours_dormant", 90));

  const s = await db.from("mouvements_stock").select("*").eq("type", "SORTIE")
    .order("created_at", { ascending: false }).limit(300);
  if (s.error) throw new Error(s.error.message);
  sorties = s.data;
  retours = sorties.length ? await paquets(() =>
    mvts().eq("type", "RETOUR").gte("created_at", sorties.at(-1).created_at)) : [];
  mouvements = await paquets(() => mvts().gte("created_at", depuis(Math.max(joursRotation, joursDormant, 56))));

  dessinerSortie(); dessinerHistorique(); dessinerRetours(); dessinerTableau(); majGraphique(mouvements); majPieces(pieces, mouvements); dessinerReglages();
}

// ---------- Sortie ----------
const champs = () => ({
  piece: trouver($("#sortie-piece").value),
  quantite: Number($("#sortie-quantite").value),
  or: $("#sortie-or").value.trim(),
  immat: $("#sortie-immat").value.trim(),
  meca: $("#sortie-meca").value.trim(),
  type: $("#sortie-type").value,
});

// Le bouton reste bloqué tant qu'il manque une information
function controler() {
  const c = champs(), manque = [];
  if (!c.piece) manque.push("la pièce");
  if (!Number.isInteger(c.quantite) || c.quantite < 1) manque.push("la quantité");
  if (!c.meca) manque.push("le destinataire");
  const trop = c.piece && c.quantite > c.piece.quantite_disponible;
  $("#sortie-dispo").textContent = c.piece ? `Disponible : ${c.piece.quantite_disponible}` : "";
  $("#sortie-blocage").textContent = trop ? `Stock insuffisant : ${c.piece.quantite_disponible} disponible(s).`
    : manque.length ? "Il manque : " + manque.join(", ") + "." : "";
  $("#btn-sortie").disabled = trop || manque.length > 0;
}

function dessinerSortie() {
  const select = $("#sortie-piece"), choisi = select.value;
  const q = $("#sortie-recherche").value.trim().toLowerCase();
  const liste = pieces.filter((p) => p.actif && (p.id === choisi && !q ||
    [p.reference_interne, p.reference_oem, p.designation].join(" ").toLowerCase().includes(q)));
  select.innerHTML = `<option value="">Choisir une pièce (${liste.length})</option>` + liste.map((p) =>
    `<option value="${p.id}">${esc(p.reference_interne)} · ${esc(p.designation)} (${p.quantite_disponible})</option>`).join("");
  select.value = liste.some((p) => p.id === choisi) ? choisi : q && liste.length === 1 ? liste[0].id : "";
  $("#liste-mecaniciens").innerHTML = mecaniciens.map((m) => `<option value="${esc(m)}">`).join("");
  if (document.activeElement !== $("#mecaniciens")) $("#mecaniciens").value = mecaniciens.join("\n");
  suggestions();
  controler();
}

// les noms des mécaniciens ne sont proposés que pour un mécanicien
function suggestions() {
  if ($("#sortie-type").value === "Mécanicien") $("#sortie-meca").setAttribute("list", "liste-mecaniciens");
  else $("#sortie-meca").removeAttribute("list");
}

async function validerSortie(e) {
  e.preventDefault();
  const c = champs();
  $("#btn-sortie").disabled = true;   // évite un double enregistrement
  const { error } = await db.rpc("enregistrer_sortie", {
    p_piece_id: c.piece.id, p_quantite: c.quantite, p_mecanicien_nom: c.meca,
    p_or_numero: c.or || null, p_immatriculation: c.immat || null, p_destinataire_type: c.type });
  if (error) { alert(error.message); return controler(); }
  e.target.reset();
  suggestions();
  await rafraichir();
  $("#sortie-succes").textContent = `✅ Sortie enregistrée : ${c.quantite} × ${c.piece.reference_interne}.`;
  $("#sortie-succes").hidden = false;
}

async function enregistrerParametre(cle, valeur) {
  const { error } = await db.from("parametres").upsert({ cle, valeur });
  if (error) return alert(error.message);
  await rafraichir();
}

// ---------- Retour ----------
const restant = (s) => s.quantite - retours.filter((r) => r.sortie_id === s.id)
  .reduce((total, r) => total + r.quantite, 0);

function dessinerHistorique() {
  const q = $("#retour-recherche").value.trim().toLowerCase();
  const liste = sorties.filter((s) => {
    const p = trouver(s.piece_id);
    return [s.or_numero, s.immatriculation, s.mecanicien_nom, p?.reference_interne, p?.designation]
      .join(" ").toLowerCase().includes(q);
  });
  $("#liste-sorties").innerHTML = liste.slice(0, 30).map((s) => {
    const p = trouver(s.piece_id), reste = restant(s);
    return `<div class="ligne" data-mvt="${s.id}"><span><strong>${esc(p?.reference_interne)}</strong> × ${s.quantite}
      ${reste < s.quantite ? `<small>(retourné : ${s.quantite - reste})</small>` : ""}
      <br><small>${esc([dateFr(s.created_at), s.or_numero, s.immatriculation,
      s.mecanicien_nom + (s.destinataire_type === "Autre personne" ? " (autre)" : "")].filter(Boolean).join(" · "))}</small></span>
      ${reste > 0 && !p?.supprime_le ? `<button class="btn btn-secondaire petit" data-retour="${s.id}">Retour</button>` : ""}</div>`;
  }).join("") || `<p class="secondaire">Aucune sortie.</p>`;
}

function dessinerRetours() {
  $("#liste-retours").innerHTML = retours.slice(0, 30).map((r) => {
    const p = trouver(r.piece_id);
    return `<button class="ligne alerte" data-mvt="${r.id}"><span><strong>${esc(p?.reference_interne)}</strong> × ${r.quantite}
      <br><small>${dateFr(r.created_at)} · ${esc(r.motif)} · ${esc(r.mecanicien_nom)}</small></span>
      <small>Détails ›</small></button>`;
  }).join("") || `<p class="secondaire">Aucun retour.</p>`;
}

function ouvrirRetour(sortie) {
  retourSur = sortie;
  $("#form-retour").reset();
  const reste = restant(sortie);
  $("#retour-info").textContent = `${trouver(sortie.piece_id)?.reference_interne} · ${reste} retournable(s)`;
  $("#retour-quantite").max = reste;
  $("#retour-quantite").value = 1;
  $("#dlg-retour").showModal();
}

async function validerRetour(e) {
  e.preventDefault();
  const bouton = e.submitter;
  bouton.disabled = true;
  const { error } = await db.rpc("enregistrer_retour", { p_sortie_id: retourSur.id,
    p_quantite: Number($("#retour-quantite").value), p_motif: $("#retour-motif").value,
    p_commentaire: $("#retour-commentaire").value });
  bouton.disabled = false;
  if (error) return alert(error.message);
  $("#dlg-retour").close();
  await rafraichir();
}

// ---------- Tableau de bord ----------
function dessinerTableau() {
  const actives = pieces.filter((p) => p.actif);
  $("#kpi-refs").textContent = actives.length;
  $("#kpi-alerte").textContent = actives.filter((p) =>
    p.quantite_disponible > 0 && p.quantite_disponible <= p.seuil_minimum).length;
  $("#kpi-rupture").textContent = actives.filter((p) => p.quantite_disponible === 0).length;
  const minuit = new Date().setHours(0, 0, 0, 0);
  const duJour = (type) => mouvements.filter((m) => m.type === type && Date.parse(m.created_at) >= minuit).length;
  $("#kpi-entrees").textContent = duJour("ENTREE");
  $("#kpi-sorties").textContent = duJour("SORTIE");
  $("#kpi-retours").textContent = duJour("RETOUR");

  // quantités réellement consommées par pièce sur N jours (sorties moins leurs retours)
  const consommation = (jours) => {
    const limite = Date.parse(depuis(jours)), parSortie = new Map(), total = new Map();
    mouvements.forEach((m) => {
      if (m.type === "SORTIE" && Date.parse(m.created_at) >= limite)
        parSortie.set(m.id, { piece: m.piece_id, n: m.quantite });
    });
    mouvements.forEach((m) => {
      if (m.type === "RETOUR" && parSortie.has(m.sortie_id)) parSortie.get(m.sortie_id).n -= m.quantite;
    });
    parSortie.forEach((s) => { if (s.n > 0) total.set(s.piece, (total.get(s.piece) || 0) + s.n); });
    return total;
  };

  const forte = [...consommation(joursRotation)].filter(([id]) => trouver(id)?.actif)
    .sort((a, b) => b[1] - a[1]).slice(0, 10);
  $("#titre-rotation").textContent = `Forte rotation (${joursRotation} jours)`;
  $("#liste-rotation").innerHTML = forte.map(([id, n], i) => {
    const p = trouver(id);
    return `<div class="ligne ok" data-fiche="${p.id}"><span><strong>${i + 1}. ${esc(p.reference_interne)}</strong><br>${esc(p.designation)}</span>
      <span class="droite"><b>${n}</b><br><small>sortie(s)</small></span></div>`;
  }).join("") || `<p class="secondaire">Aucune sortie sur la période.</p>`;

  const sorties_ = consommation(joursDormant), limite = Date.parse(depuis(joursDormant));
  // une pièce créée récemment n'est pas encore "dormante"
  const dormantes = actives.filter((p) => !sorties_.has(p.id) && Date.parse(p.created_at) < limite);
  $("#titre-dormantes").textContent = `Pièces dormantes (${joursDormant} jours) : ${dormantes.length}`;
  $("#liste-dormantes").innerHTML = dormantes.slice(0, 50).map((p) =>
    `<div class="ligne dormant" data-fiche="${p.id}"><span><strong>${esc(p.reference_interne)}</strong><br>${esc(p.designation)}</span>
      <span class="droite"><b>${p.quantite_disponible}</b><br><small>en stock</small></span></div>`).join("")
    || `<p class="secondaire">Aucune pièce dormante.</p>`;
}

function dessinerReglages() {
  [["#jours-rotation", joursRotation], ["#jours-dormant", joursDormant]].forEach(([id, v]) => {
    if (document.activeElement !== $(id)) $(id).value = v;
  });
}

export function initAtelier(client, recharger) {
  db = client;
  rafraichir = recharger;
  majGraphique = creerGraphique($("#graphique"), ["jours", "semaines"]);
  majPieces = creerGraphiquePieces($("#graphique-pieces"));
  const sur = (s, ev, f) => $(s).addEventListener(ev, f);
  sur("#form-sortie", "input", () => { $("#sortie-succes").hidden = true; controler(); });
  sur("#sortie-recherche", "input", dessinerSortie);
  sur("#form-sortie", "submit", validerSortie);
  sur("#sortie-type", "change", suggestions);
  sur("#btn-mecaniciens", "click", () => enregistrerParametre("mecaniciens",
    [...new Set($("#mecaniciens").value.split("\n").map((m) => m.trim()).filter(Boolean))]));
  sur("#retour-recherche", "input", dessinerHistorique);
  sur("#liste-sorties", "click", (e) => {
    const s = sorties.find((x) => x.id === e.target.dataset.retour);
    if (s) ouvrirRetour(s);
  });
  sur("#form-retour", "submit", validerRetour);
  [["#jours-rotation", "jours_rotation"], ["#jours-dormant", "jours_dormant"]].forEach(([id, cle]) =>
    sur(id, "change", (e) => {
      const n = Number(e.target.value);
      if (Number.isInteger(n) && n >= 1 && n <= 730) enregistrerParametre(cle, n);
    }));
  // toucher une tuile ouvre le stock filtré
  sur("#tuiles", "click", (e) => {
    const t = e.target.closest("[data-voir]");
    if (!t) return;
    document.querySelector('[data-onglet="stock"]').click();
    document.querySelector(`[data-filtre="${t.dataset.voir}"]`).click();
  });
}
