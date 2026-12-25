// Fiche article A4 et étiquettes : toutes les infos, noir sur blanc, sans prix
let db, dialogue, contexte;
const $ = (s) => document.querySelector(s);
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ou = (v) => (v === null || v === undefined || v === "" ? "—" : esc(v));
const dateFr = (d) => new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

// Affiche un rapport dans le même aperçu (sans compteur d'étiquettes)
export function apercuRapport(html) {
  contexte = { enregistre: true };
  const zone = $("#zone-impression");
  zone.className = "a4";
  zone.style.zoom = 1;
  zone.innerHTML = html;
  $("#style-page").textContent = "@page { size: A4; margin: 8mm; }";
  document.body.classList.add("mode-apercu");
  ajusterZoom();
  window.scrollTo(0, 0);
}

export function telechargerCsv(nom, lignes) {
  const cellule = (v) => {
    let t = String(v ?? "");
    if (/^[=+\-@]/.test(t) && !/^[+-]?\d+$/.test(t)) t = "'" + t;   // pas de formule dans Excel
    return `"${t.replace(/"/g, '""')}"`;
  };
  const texte = "\ufeff" + lignes.map((l) => l.map(cellule).join(";")).join("\r\n");
  const lien = document.createElement("a");
  lien.href = URL.createObjectURL(new Blob([texte], { type: "text/csv;charset=utf-8" }));
  lien.download = nom;
  lien.click();
}

export function initImpression(client) {
  db = client;
  dialogue = $("#dlg-impression");
  $("#form-impression").addEventListener("submit", preparer);
  $("#btn-imprimer").addEventListener("click", imprimer);
  $("#btn-fermer-apercu").addEventListener("click", fermerApercu);
}

// piece : la pièce ; mouvement : le bon d'entrée concerné (facultatif)
export function demanderImpression(piece, mouvement = null) {
  contexte = { piece, mouvement };
  $("#imp-piece").textContent = `${piece.reference_interne} · ${piece.designation}`;
  $("#imp-copies").value = mouvement ? Math.min(mouvement.quantite, 500) : 1;
  dialogue.showModal();
}

async function lire(requete) {
  const { data, error } = await requete;
  if (error) throw new Error(error.message);
  return data;
}

async function preparer(e) {
  e.preventDefault();
  const bouton = e.submitter;
  bouton.disabled = true;
  try {
    const id = contexte.piece.id;
    const mvts = () => db.from("mouvements_stock").select("*, fournisseurs(*)")
      .eq("piece_id", id).order("created_at", { ascending: false });
    const [piece, historique, entrees, sorties] = await Promise.all([
      lire(db.from("pieces").select("*").eq("id", id).single()),
      lire(mvts().limit(8)),
      lire(mvts().eq("type", "ENTREE").limit(1)),
      lire(mvts().eq("type", "SORTIE").limit(1)),
    ]);
    Object.assign(contexte, {
      piece, historique,
      entree: contexte.mouvement ? { ...entrees[0], ...contexte.mouvement } : entrees[0],
      sortie: sorties[0],
      copies: Number($("#imp-copies").value),
      mode: $("#imp-mode").value,       // A4 ou ETIQUETTE
      format: $("#imp-format").value,   // planche, 58 ou 80
      enregistre: false,
    });
    // le fournisseur du bon choisi n'est pas toujours celui de la dernière entrée
    const fid = contexte.entree?.fournisseur_id;
    contexte.fournisseur = fid
      ? await lire(db.from("fournisseurs").select("*").eq("id", fid).single()) : null;
    dessiner(piece.nb_etiquettes_imprimees + 1, piece.nb_etiquettes_imprimees + contexte.copies);
    dialogue.close();
    document.body.classList.add("mode-apercu");
    ajusterZoom();
    window.scrollTo(0, 0);
  } catch (err) {
    alert("Impossible de préparer l'impression : " + err.message);
  }
  bouton.disabled = false;
}

function entete(type) {
  return `<header class="p-entete"><img src="./assets/logo-mono.svg" alt="">
    <div><strong>SMART GESTION</strong><span>${type}</span></div>
    <small>Imprimé le<br>${dateFr(Date.now())}</small></header>`;
}

function codes(piece) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  window.JsBarcode(svg, piece.code_barre, { format: "CODE128", displayValue: true, height: 46,
    width: 2, margin: 0, fontSize: 14, lineColor: "#000000", background: "#ffffff" });
  // viewBox : le code-barres se réduit sans être coupé
  svg.setAttribute("viewBox", `0 0 ${parseFloat(svg.getAttribute("width"))} ${parseFloat(svg.getAttribute("height"))}`);
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  const boite = document.createElement("div");
  new window.QRCode(boite, { text: piece.code_barre, width: 256, height: 256,
    colorDark: "#000000", colorLight: "#ffffff" });
  const qr = boite.querySelector("canvas").toDataURL("image/png");
  return `<div class="p-codes">${svg.outerHTML}<img src="${qr}" alt="QR Code"></div>`;
}

const tableau = (lignes) => `<table class="p-champs">${lignes.map(([k, v]) =>
  `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</table>`;

function dessiner(premier, total) {
  const { piece: p, entree: en, sortie: so, fournisseur: f, historique, copies, mode, format } = contexte;
  const ident = [["Réf. OEM", ou(p.reference_oem)], ["Désignation", ou(p.designation)],
    ["Catégorie", ou(p.categorie)], ["Emplacement", ou(p.emplacement)]];
  const stock = [["Qté disponible", p.quantite_disponible], ["Qté réservée", p.quantite_reservee],
    ["Seuil minimum", p.seuil_minimum], ["Qté du colis reçu", ou(en?.quantite)]];
  const trace = (numero) => [["Lot", ou(en?.lot_numero)], ["N° d'étiquette", numero],
    ["Étiquettes imprimées", total], ["Dernier OR", ou(so?.or_numero)],
    ["Immatriculation", ou(contexte.mouvement?.immatriculation || so?.immatriculation)], ["Destinataire", ou(so?.mecanicien_nom)]];
  const fourn = [["Fournisseur", ou(f?.nom)], ["Téléphone", ou(f?.telephone)],
    ["Délai de livraison", f ? `${f.delai_jours} jour(s)` : "—"]];
  const bloc = codes(p);
  const pied = `<footer class="p-pied">Smart gestion • Stock &amp; Atelier • Document A4</footer>`;

  const fiche = (n) => `<article class="p-fiche">${entete("FICHE ARTICLE")}
    <div class="p-ref">${esc(p.reference_interne)}</div>
    <h3>1. Identification &amp; Stock</h3>
    <div class="p-colonnes">${tableau(ident)}${tableau(stock)}</div>
    ${bloc}
    <h3>2. Traçabilité &amp; derniers mouvements</h3>
    ${tableau(trace(n))}
    <table class="p-histo"><tr><th>Date</th><th>Type</th><th>Qté</th><th>OR / Plaque</th><th>Destinataire / Motif / Lot</th></tr>
    ${historique.map((m) => `<tr><td>${dateFr(m.created_at)}</td><td>${m.type}</td><td>${m.quantite}</td>
      <td>${ou([m.or_numero, m.immatriculation].filter(Boolean).join(" / "))}</td>
      <td>${ou([m.mecanicien_nom, m.motif, m.lot_numero].filter(Boolean).join(" · "))}</td></tr>`).join("")
      || `<tr><td colspan="5">Aucun mouvement</td></tr>`}</table>
    <h3>3. Fournisseur</h3>${tableau(fourn)}${pied}</article>`;

  const etiquette = (n) => `<article class="p-etiquette">${entete("ÉTIQUETTE")}
    <div class="p-ref">${esc(p.reference_interne)}</div>
    ${bloc}${tableau([...ident, ...stock, ...trace(n), ...fourn])}${pied}</article>`;

  const numeros = Array.from({ length: copies }, (_, i) => premier + i);
  let html;
  if (mode === "A4") {
    html = numeros.map(fiche).join("");
  } else if (format === "planche") {
    html = "";
    for (let i = 0; i < numeros.length; i += 4) {
      html += `<section class="p-planche">${numeros.slice(i, i + 4).map(etiquette).join("")}</section>`;
    }
  } else {
    html = numeros.map(etiquette).join("");
  }
  const zone = $("#zone-impression");
  zone.className = mode === "A4" || format === "planche" ? "a4" : `thermique t${format}`;
  zone.innerHTML = html;

  const page = mode === "A4" || format === "planche"
    ? "size: A4; margin: 8mm"
    : `size: ${format}mm ${format === "58" ? 170 : 160}mm; margin: 2mm`;
  $("#style-page").textContent = `@page { ${page}; }`;
}

function ajusterZoom() {
  const zone = $("#zone-impression");
  zone.style.zoom = 1;
  const largeur = zone.firstElementChild?.offsetWidth || 1;
  zone.style.zoom = Math.min(1, (window.innerWidth - 16) / largeur);
}

async function imprimer() {
  const bouton = $("#btn-imprimer");
  bouton.disabled = true;
  if (!contexte.enregistre) {
    const { data, error } = await db.rpc("enregistrer_impression", {
      p_piece_id: contexte.piece.id, p_copies: contexte.copies,
      p_mode: contexte.mode, p_mouvement_id: contexte.mouvement?.id ?? null });
    if (error) {
      alert("Impression non enregistrée : " + error.message);
      bouton.disabled = false;
      return;
    }
    contexte.enregistre = true;   // relancer l'impression ne recompte pas
    dessiner(data.premier_numero, data.premier_numero + data.copies - 1);
    ajusterZoom();
  }
  await Promise.all([...document.querySelectorAll("#zone-impression img")]
    .map((i) => i.decode().catch(() => {})));
  window.print();
  bouton.disabled = false;
}

function fermerApercu() {
  document.body.classList.remove("mode-apercu");
  $("#zone-impression").innerHTML = "";
}
