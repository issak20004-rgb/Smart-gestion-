import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const $ = (selecteur) => document.querySelector(selecteur);
let db = null;          // client Supabase
let connecte = null;    // évite de réafficher l'écran inutilement

function montrerErreur(message) {
  const zone = $("#erreur-connexion");
  zone.textContent = message;
  zone.hidden = !message;
}

function afficher(session) {
  $("#chargement").hidden = true;
  $("#ecran-connexion").hidden = !!session;
  $("#application").hidden = !session;
  if (session && !connecte) {
    $("#compte").textContent = "Connecté : " + session.user.email;
    // setTimeout : ne pas interroger la base pendant l'événement de connexion
    setTimeout(testerBase, 0);
  }
  connecte = !!session;
}

async function testerBase() {
  const { count, error } = await db.from("pieces").select("*", { count: "exact", head: true });
  $("#test-base").textContent = error
    ? "❌ Base inaccessible. Vérifiez l'étape 1 et config.js. " + (error.message || "")
    : `✅ Base connectée : ${count} pièce(s).`;
}

function ouvrirOnglet(nom) {
  document.querySelectorAll("[data-vue]").forEach((v) => (v.hidden = v.dataset.vue !== nom));
  document.querySelectorAll("[data-onglet]").forEach((b) => b.classList.toggle("actif", b.dataset.onglet === nom));
  window.scrollTo(0, 0);
}
document.querySelectorAll("[data-onglet]").forEach((b) =>
  b.addEventListener("click", () => ouvrirOnglet(b.dataset.onglet)));

$("#form-connexion").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db) return;
  const bouton = e.target.querySelector("button");
  bouton.disabled = true;
  montrerErreur("");
  const { error } = await db.auth.signInWithPassword({
    email: $("#email").value.trim(),
    password: $("#mot-de-passe").value,
  });
  if (error) {
    montrerErreur(error.message === "Invalid login credentials"
      ? "Email ou mot de passe incorrect."
      : "Connexion impossible : " + error.message);
  }
  $("#mot-de-passe").value = "";
  bouton.disabled = false;
});

$("#btn-deconnexion").addEventListener("click", () => db.auth.signOut({ scope: "local" }));

// État du réseau
function majReseau() {
  const badge = $("#etat-reseau");
  badge.textContent = navigator.onLine ? "En ligne" : "Hors ligne";
  badge.classList.toggle("hors-ligne", !navigator.onLine);
}
addEventListener("online", majReseau);
addEventListener("offline", majReseau);
majReseau();

// Installation (Android / PC). Sur iPhone : Partager > Sur l'écran d'accueil
let invite = null;
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  invite = e;
  $("#btn-installer").hidden = false;
});
$("#btn-installer").addEventListener("click", async () => {
  await invite.prompt();
  $("#btn-installer").hidden = true;
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js");

// Démarrage
if (!window.supabase) {
  afficher(null);
  montrerErreur("Impossible de charger Supabase. Vérifiez votre connexion Internet.");
} else if (SUPABASE_URL.includes("VOTRE-PROJET") || SUPABASE_KEY.includes("VOTRE_CLE")) {
  afficher(null);
  montrerErreur("Remplissez d'abord le fichier config.js (adresse et clé Supabase).");
} else {
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  db.auth.onAuthStateChange((_evenement, session) => afficher(session));
}
