// Historique cliquable et fiches détaillées (mouvement ou pièce)
import { esc } from "./impression.js";
import { creerGraphique } from "./graphique.js";

const $ = (s) => document.querySelector(s);
let db, rafraichir, aEffacer = null, pieces = [], mouvements = [], filtre = "", visibles = 15;

const NOMS = { ENTREE: "Entrée", SORTIE: "Sortie", RETOUR: "Retour", AJUSTEMENT: "Ajustement" };
const trouver = (id) => pieces.find((p) => p.id === id);
const dateFr = (d) => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const qte = (m) => (m.type === "AJUSTEMENT" && m.quantite > 0 ? "+" : "") + m.quantite;

export async function chargerHistorique(listePieces) {
  pieces = listePieces;
  let requete = db.from("mouvements_stock").select("*").order("created_at", { ascending: false }).limit(300);
  if (filtre) requete = requete.eq("type", filtre);
  const { data, error } = await requete;
  if (error) throw new Error(error.message);
  mouvements = data;
  dessiner();
}

const ligne = (m) => {
  const p = trouver(m.piece_id);
  return `<button class="ligne" data-mvt="${m.id}"><span><strong>${NOMS[m.type]} · ${esc(p?.reference_interne)}</strong>
    <br>${esc(p?.designation)}<br><small>${dateFr(m.created_at)}${m.motif ? " · " + esc(m.motif) : ""}
    ${m.immatriculation || m.or_numero ? " · " + esc(m.immatriculation || m.or_numero) : ""}</small></span>
    <span class="droite"><b>${qte(m)}</b><br><small>Détails ›</small></span></button>`;
};

function dessiner() {
  const q = $("#histo-recherche").value.trim().toLowerCase();
  const liste = mouvements.filter((m) => {
    const p = trouver(m.piece_id);
    return [p?.reference_interne, p?.designation, m.or_numero, m.immatriculation, m.mecanicien_nom, m.motif, m.lot_numero]
      .join(" ").toLowerCase().includes(q);
  });
  $("#liste-historique").innerHTML = liste.slice(0, visibles).map(ligne).join("")
    || `<p class="secondaire">Aucune activité.</p>`;
  $("#btn-histo-plus").hidden = liste.length <= visibles;
}

// ---------- Fiches détaillées ----------
async function lire(requete) {
  const { data, error } = await requete;
  if (error) throw new Error(error.message);
  return data;
}

// n'affiche que les informations remplies
const bloc = (titre, champs) => {
  const lignes = champs.filter(([, v]) => v !== null && v !== undefined && v !== "");
  return lignes.length ? `<h3>${titre}</h3><dl>${lignes.map(([k, v]) =>
    `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : "";
};

const blocPiece = (p) => bloc("La pièce", [["Référence", p.reference_interne], ["Réf. OEM", p.reference_oem],
  ["Désignation", p.designation], ["Catégorie", p.categorie], ["Emplacement", p.emplacement],
  ["Disponible", p.quantite_disponible], ["Réservé", p.quantite_reservee], ["Seuil minimum", p.seuil_minimum],
  ["Étiquettes imprimées", p.nb_etiquettes_imprimees],
  ["État", p.supprime_le ? "Supprimée le " + dateFr(p.supprime_le) : p.actif === false ? "Archivée" : "Active"]]);

function montrer(titre, html) {
  $("#detail-titre").textContent = titre;
  $("#detail-corps").innerHTML = html;
  const d = $("#dlg-detail");
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  $("#dlg-detail .carte").scrollTop = 0;
}

async function detailMouvement(id) {
  const m = await lire(db.from("mouvements_stock").select("*").eq("id", id).single());
  const [p, f, origine, retours] = await Promise.all([
    lire(db.from("pieces").select("*").eq("id", m.piece_id).single()),
    m.fournisseur_id ? lire(db.from("fournisseurs").select("*").eq("id", m.fournisseur_id).single()) : null,
    m.sortie_id ? lire(db.from("mouvements_stock").select("*").eq("id", m.sortie_id).single()) : null,
    m.type === "SORTIE" ? lire(db.from("mouvements_stock").select("*").eq("sortie_id", id).order("created_at")) : [],
  ]);
  montrer(`${NOMS[m.type]} · ${p.reference_interne}`,
    (m.type === "RETOUR" ? bloc("Pourquoi ce retour ?", [["Motif", m.motif],
      ["Explication", m.commentaire || "Aucune précision saisie"]]) : "")
    + bloc("L'opération", [["Date", dateFr(m.created_at)], ["Quantité", qte(m)], ["Numéro d'OR", m.or_numero],
      ["Immatriculation", m.immatriculation], ["Destinataire", m.mecanicien_nom], ["Qualité", m.destinataire_type], ["Lot", m.lot_numero],
      ["Motif", m.type === "RETOUR" ? null : m.motif]])
    + (origine ? bloc("Sortie d'origine", [["Date", dateFr(origine.created_at)], ["Quantité sortie", origine.quantite]]) : "")
    + retours.map((r) => bloc("Retour sur cette sortie", [["Date", dateFr(r.created_at)], ["Quantité", r.quantite],
      ["Motif", r.motif], ["Explication", r.commentaire]])).join("")
    + (f ? bloc("Fournisseur", [["Nom", f.nom], ["Téléphone", f.telephone], ["Spécialité", f.specialite],
      ["Délai (jours)", f.delai_jours]]) : "")
    + blocPiece(p)
    + `<button type="button" class="btn btn-secondaire" data-fiche="${p.id}">Tout l'historique de cette pièce</button>`);
}

async function detailPiece(id) {
  const unAn = new Date(Date.now() - 366 * 86400000).toISOString();
  const [trouvees, liste, annee] = await Promise.all([
    lire(db.from("pieces").select("*").eq("id", id)),
    lire(db.from("mouvements_stock").select("*").eq("piece_id", id).order("created_at", { ascending: false }).limit(100)),
    lire(db.from("mouvements_stock").select("type, quantite, created_at").eq("piece_id", id)
      .gte("created_at", unAn).order("created_at", { ascending: false }).limit(1000)),
  ]);
  const p = trouvees[0];
  if (!p) return montrer("Pièce supprimée", `<p>Cette pièce n'existe plus.</p>`);
  montrer(p.reference_interne, `<h3>Entrées et sorties</h3><div id="graphique-piece"></div>`
    + blocPiece(p) + `<h3>Son historique</h3><div class="liste">${
    liste.map(ligne).join("") || `<p class="secondaire">Aucun mouvement.</p>`}</div>`
    + (liste.length ? `<button type="button" class="btn btn-danger" data-effacer="${p.id}"
      data-ref="${esc(p.reference_interne)}">Supprimer l'historique de cette pièce</button>` : ""));
  creerGraphique($("#graphique-piece"), ["semaines", "mois"])(annee);
}

async function effacer(e) {
  e.preventDefault();
  const bouton = e.submitter;
  bouton.disabled = true;
  const { data, error } = await db.rpc("supprimer_historique",
    { p_piece_id: aEffacer, p_mot_de_passe: $("#effacer-mdp").value });
  bouton.disabled = false;
  $("#effacer-mdp").value = "";
  if (error) return alert(error.message);
  $("#dlg-effacer").close();
  $("#dlg-detail").close();
  await rafraichir();
  alert(`Historique supprimé : ${data} mouvement(s).`);
}

export function initHistorique(client, recharger) {
  db = client;
  rafraichir = recharger;
  $("#form-effacer").addEventListener("submit", effacer);
  $("#histo-recherche").addEventListener("input", () => { visibles = 15; dessiner(); });
  $("#btn-histo-plus").addEventListener("click", () => { visibles += 15; dessiner(); });
  $("#histo-filtres").addEventListener("click", (e) => {
    if (e.target.dataset.type === undefined) return;
    filtre = e.target.dataset.type;
    visibles = 15;
    document.querySelectorAll("[data-type]").forEach((b) => b.classList.toggle("actif", b === e.target));
    chargerHistorique(pieces).catch((err) => alert(err.message));
  });
  // un seul écouteur pour toutes les listes de l'application
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-retour], [data-reimprimer]")) return;
    const x = e.target.closest("[data-effacer]");
    if (x) {
      aEffacer = x.dataset.effacer;
      $("#form-effacer").reset();
      $("#effacer-ref").textContent = x.dataset.ref;
      return $("#dlg-effacer").showModal();
    }
    const m = e.target.closest("[data-mvt]"), p = e.target.closest("[data-fiche]");
    const action = m ? detailMouvement(m.dataset.mvt) : p ? detailPiece(p.dataset.fiche) : null;
    action?.catch((err) => alert("Impossible d'afficher les détails : " + err.message));
  });
}
