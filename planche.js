// Planche d'étiquettes : on ajoute au fil de la journée, on imprime quand on veut (4 par page A4)
import { esc, apercuPlanche } from "./impression.js";

const $ = (s) => document.querySelector(s);
const PAR_PAGE = 4;
let db, pieces = [], planche = [];
let file = Promise.resolve();   // les modifications sont faites l'une après l'autre

const trouver = (id) => pieces.find((p) => p.id === id);

async function lire() {
  const { data, error } = await db.from("parametres").select("valeur").eq("cle", "planche").maybeSingle();
  if (error) throw new Error(error.message);
  return data?.valeur ?? [];
}

// La planche est gardée dans la base : la même sur tous vos appareils
function modifier(changement) {
  file = file.then(async () => {
    const nouvelle = changement(await lire());
    const { error } = await db.from("parametres").upsert({ cle: "planche", valeur: nouvelle });
    if (error) throw new Error(error.message);
    planche = nouvelle;
    dessiner();
  }).catch((err) => alert("Planche non enregistrée : " + err.message));
  return file;
}

export function ajouterPlanche(pieceId, mouvementId = null, copies = 1) {
  const ajout = Array.from({ length: copies }, () =>
    ({ id: crypto.randomUUID(), piece_id: pieceId, mouvement_id: mouvementId }));
  return modifier((liste) => [...liste, ...ajout]);
}

export function demanderAjout(pieceId, mouvementId = null, defaut = 1) {
  const reponse = prompt("Combien d'étiquettes ajouter à la planche ?", defaut);
  if (reponse === null) return;
  const n = Number(reponse);
  if (!Number.isInteger(n) || n < 1 || n > 100) return alert("Entrez un nombre entre 1 et 100.");
  return ajouterPlanche(pieceId, mouvementId, n).then(() => alert(`${n} étiquette(s) ajoutée(s) à la planche.`));
}

export async function chargerPlanche(listePieces) {
  pieces = listePieces;
  planche = await lire();
  dessiner();
}

// les pièces supprimées ne sont plus imprimées
const valides = () => planche.filter((e) => trouver(e.piece_id) && !trouver(e.piece_id).supprime_le);

function dessiner() {
  const liste = valides(), pages = Math.ceil(liste.length / PAR_PAGE);
  $("#btn-planche").textContent = `Planche d'étiquettes : ${liste.length} (${pages} page${pages > 1 ? "s" : ""})`;
  let html = "";
  for (let p = 0; p < pages; p++) {
    html += `<h3>Page ${p + 1}</h3><div class="feuille">` + Array.from({ length: PAR_PAGE }, (_, i) => {
      const e = liste[p * PAR_PAGE + i];
      if (!e) return `<div class="case vide">Libre</div>`;
      const piece = trouver(e.piece_id);
      return `<div class="case"><strong>${esc(piece.reference_interne)}</strong><small>${esc(piece.designation)}</small>
        <button type="button" class="btn btn-secondaire petit" data-retirer="${e.id}">Retirer</button></div>`;
    }).join("") + `</div>`;
  }
  $("#planche-pages").innerHTML = html || `<p class="secondaire">La planche est vide.</p>`;
  $("#btn-planche-imprimer").disabled = !liste.length;
  $("#btn-planche-vider").disabled = !planche.length;
}

function vider(apres) {
  if (!confirm("Vider la planche ? Faites-le seulement si les étiquettes sont bien imprimées ou inutiles.")) return;
  modifier(() => []).then(apres);
}

export function initPlanche(client) {
  db = client;
  $("#btn-planche").addEventListener("click", () => $("#dlg-planche").showModal());
  $("#planche-pages").addEventListener("click", (e) => {
    const id = e.target.dataset.retirer;
    if (id) modifier((liste) => liste.filter((x) => x.id !== id));
  });
  $("#btn-planche-vider").addEventListener("click", () => vider());
  $("#btn-apercu-vider").addEventListener("click", () => vider(() => $("#btn-fermer-apercu").click()));
  $("#btn-planche-imprimer").addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      await apercuPlanche(valides());
      $("#dlg-planche").close();
    } catch (err) { alert("Impossible de préparer la planche : " + err.message); }
    e.target.disabled = false;
  });
}
