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
  $("#zone-impression").style.zoom = 1;
  afficher(html);
  ouvrirApercu();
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

async function donnees(id, mouvement) {
  const mvts = () => db.from("mouvements_stock").select("*, fournisseurs(*)")
    .eq("piece_id", id).order("created_at", { ascending: false });
  const [piece, historique, entrees, sorties] = await Promise.all([
    lire(db.from("pieces").select("*").eq("id", id).single()),
    lire(mvts().limit(8)),
    lire(mvts().eq("type", "ENTREE").limit(1)),
    lire(mvts().eq("type", "SORTIE").limit(1)),
  ]);
  const entree = mouvement ? { ...entrees[0], ...mouvement } : entrees[0];
  // le fournisseur du bon choisi n'est pas toujours celui de la dernière entrée
  const fid = entree?.fournisseur_id;
  const fournisseur = fid ? await lire(db.from("fournisseurs").select("*").eq("id", fid).single()) : null;
  return { piece, historique, entree, sortie: sorties[0], fournisseur, mouvement };
}

async function preparer(e) {
  e.preventDefault();
  const bouton = e.submitter;
  bouton.disabled = true;
  try {
    Object.assign(contexte, await donnees(contexte.piece.id, contexte.mouvement), {
      copies: Number($("#imp-copies").value),
      mode: $("#imp-mode").value,       // A4 ou ETIQUETTE
      format: $("#imp-format").value,   // planche, 58 ou 80
      enregistre: false, planche: null,
    });
    const piece = contexte.piece;
    dessiner(piece.nb_etiquettes_imprimees + 1, piece.nb_etiquettes_imprimees + contexte.copies);
    dialogue.close();
    ouvrirApercu();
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

const PIED = `<footer class="p-pied">Smart gestion • Stock &amp; Atelier • Document A4</footer>`;

// toutes les informations d'une pièce, prêtes à afficher
function champs(d, total) {
  const { piece: p, entree: en, sortie: so, fournisseur: f, mouvement } = d;
  return {
    ident: [["Réf. OEM", ou(p.reference_oem)], ["Désignation", ou(p.designation)],
      ["Catégorie", ou(p.categorie)], ["Emplacement", ou(p.emplacement)]],
    stock: [["Qté disponible", p.quantite_disponible], ["Qté réservée", p.quantite_reservee],
      ["Seuil minimum", p.seuil_minimum], ["Qté du colis reçu", ou(en?.quantite)]],
    trace: (numero) => [["Lot", ou(en?.lot_numero)], ["N° d'étiquette", numero],
      ["Étiquettes imprimées", total], ["Dernier OR", ou(mouvement?.or_numero || so?.or_numero)],
      ["Immatriculation", ou(mouvement?.immatriculation || so?.immatriculation)], ["Destinataire", ou(so?.mecanicien_nom)]],
    fourn: [["Fournisseur", ou(f?.nom)], ["Téléphone", ou(f?.telephone)],
      ["Délai de livraison", f ? `${f.delai_jours} jour(s)` : "—"]],
  };
}

// grande étiquette : identification en pleine largeur, le reste sur deux colonnes
function tableauCompact(ident, autres) {
  let html = ident.map(([k, v]) => `<tr><th>${k}</th><td colspan="3">${v}</td></tr>`).join("");
  for (let i = 0; i < autres.length; i += 2) {
    const [a, b] = [autres[i], autres[i + 1] || ["", ""]];
    html += `<tr><th>${a[0]}</th><td>${a[1]}</td><th>${b[0]}</th><td>${b[1]}</td></tr>`;
  }
  return `<table class="p-champs p-compact">
    <colgroup><col style="width:26%"><col style="width:24%"><col style="width:26%"><col style="width:24%"></colgroup>${html}</table>`;
}

function etiquette(d, numero, total, compacte = false) {
  const c = champs(d, total);
  return `<article class="p-etiquette">${entete("ÉTIQUETTE")}
    <div class="p-ref${d.piece.reference_interne.length > 14 ? " longue" : ""}">${esc(d.piece.reference_interne)}</div>
    ${codes(d.piece)}${compacte
      ? tableauCompact(c.ident, [...c.stock, ...c.trace(numero), ...c.fourn])
      : tableau([...c.ident, ...c.stock, ...c.trace(numero), ...c.fourn])}${PIED}</article>`;
}

// 4 étiquettes par page A4
function pages(etiquettes) {
  let html = "";
  for (let i = 0; i < etiquettes.length; i += 4) {
    html += `<section class="p-planche">${etiquettes.slice(i, i + 4).join("")}</section>`;
  }
  return html;
}

function afficher(html, thermique = null) {
  const zone = $("#zone-impression");
  zone.className = thermique ? `thermique t${thermique}` : "a4";
  zone.innerHTML = html;
  const page = thermique
    ? `size: ${thermique}mm ${thermique === "58" ? 170 : 160}mm; margin: 2mm`
    : "size: A4; margin: 8mm";
  $("#style-page").textContent = `@page { ${page}; }`;
}

function dessiner(premier, total) {
  const { piece: p, historique, copies, mode, format } = contexte;
  const c = champs(contexte, total);
  const fiche = (n) => `<article class="p-fiche">${entete("FICHE ARTICLE")}
    <div class="p-ref">${esc(p.reference_interne)}</div>
    <h3>1. Identification &amp; Stock</h3>
    <div class="p-colonnes">${tableau(c.ident)}${tableau(c.stock)}</div>
    ${codes(p)}
    <h3>2. Traçabilité &amp; derniers mouvements</h3>
    ${tableau(c.trace(n))}
    <table class="p-histo"><tr><th>Date</th><th>Type</th><th>Qté</th><th>OR / Plaque</th><th>Destinataire / Motif / Lot</th></tr>
    ${historique.map((m) => `<tr><td>${dateFr(m.created_at)}</td><td>${m.type}</td><td>${m.quantite}</td>
      <td>${ou([m.or_numero, m.immatriculation].filter(Boolean).join(" / "))}</td>
      <td>${ou([m.mecanicien_nom, m.motif, m.lot_numero].filter(Boolean).join(" · "))}</td></tr>`).join("")
      || `<tr><td colspan="5">Aucun mouvement</td></tr>`}</table>
    <h3>3. Fournisseur</h3>${tableau(c.fourn)}${PIED}</article>`;

  const numeros = Array.from({ length: copies }, (_, i) => premier + i);
  if (mode === "A4") return afficher(numeros.map(fiche).join(""));
  const etiquettes = numeros.map((n) => etiquette(contexte, n, total, format === "planche"));
  if (format === "planche") afficher(pages(etiquettes));
  else afficher(etiquettes.join(""), format);
}

// ---------- Planche (plusieurs pièces) ----------
function dessinerPlanche() {
  const suivant = new Map(), totaux = new Map();
  contexte.planche.forEach((g) => totaux.set(g.piece.id, g.premier + g.copies - 1));
  afficher(pages(contexte.items.map((e) => {
    const g = contexte.planche.find((x) => x.cle === `${e.piece_id}|${e.mouvement_id}`);
    const n = suivant.get(g.cle) ?? g.premier;
    suivant.set(g.cle, n + 1);
    return etiquette(g, n, totaux.get(g.piece.id), true);
  })));
}

export async function apercuPlanche(items) {
  const groupes = new Map();
  for (const e of items) {
    const cle = `${e.piece_id}|${e.mouvement_id}`;
    if (groupes.has(cle)) { groupes.get(cle).copies++; continue; }
    let mouvement = null;
    if (e.mouvement_id) {
      mouvement = (await lire(db.from("mouvements_stock").select("*").eq("id", e.mouvement_id)))[0] ?? null;
    }
    groupes.set(cle, { cle, copies: 1, ...(await donnees(e.piece_id, mouvement)) });
  }
  // numéros prévus (confirmés au moment de l'impression)
  const compteur = new Map();
  groupes.forEach((g) => {
    g.premier = (compteur.get(g.piece.id) ?? g.piece.nb_etiquettes_imprimees) + 1;
    compteur.set(g.piece.id, g.premier + g.copies - 1);
  });
  contexte = { items, planche: [...groupes.values()], enregistre: false };
  dessinerPlanche();
  ouvrirApercu();
}

function ouvrirApercu() {
  $("#btn-apercu-vider").hidden = !contexte.planche;
  document.body.classList.add("mode-apercu");
  ajusterZoom();
  window.scrollTo(0, 0);
}

async function enregistrerPlanche() {
  for (const g of contexte.planche) {
    if (g.compte) continue;   // déjà compté si on relance après une erreur
    const { data, error } = await db.rpc("enregistrer_impression", { p_piece_id: g.piece.id,
      p_copies: g.copies, p_mode: "ETIQUETTE", p_mouvement_id: g.mouvement?.id ?? null });
    if (error) throw new Error(error.message);
    g.premier = data.premier_numero;
    g.compte = true;
  }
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
  if (contexte.planche && !contexte.enregistre) {
    try {
      await enregistrerPlanche();
    } catch (err) {
      alert("Impression non enregistrée : " + err.message);
      bouton.disabled = false;
      return;
    }
    contexte.enregistre = true;
    dessinerPlanche();
    ajusterZoom();
  } else if (!contexte.enregistre) {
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
