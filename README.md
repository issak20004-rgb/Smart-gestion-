# Smart gestion

Gestion des pièces de rechange et du magasin d'atelier (sans prix). PWA : HTML/CSS/JS + Supabase.

## Mise en ligne sur GitHub Pages
1. Créez un dépôt **public** `smart-gestion`.
2. **Add file > Upload files** : envoyez tous les fichiers (sauf le dossier `assets`), puis **Commit changes**.
3. **Add file > Create new file**, nom `assets/a.txt`, pour créer le dossier. Ouvrez-le et envoyez les 4 images.
4. **Settings > Pages > Deploy from a branch** : `main`, `/ (root)`, **Save**.
5. Adresse : `https://VOTRE-PSEUDO.github.io/smart-gestion/`

## Supabase
1. SQL Editor : lancer `smart-gestion-etape1.sql`.
2. SQL Editor : lancer ensuite `smart-gestion-mise-a-jour-2.sql`, puis `smart-gestion-mise-a-jour-3.sql` , `smart-gestion-mise-a-jour-4.sql` , `smart-gestion-mise-a-jour-5.sql` , `smart-gestion-mise-a-jour-6.sql` et `smart-gestion-mise-a-jour-7.sql`.
3. Authentication : créer votre compte, puis **désactiver les nouvelles inscriptions**.
4. `config.js` : URL du projet et clé **publishable** (jamais la clé secrète).

## Installer sur le téléphone
- Android (Chrome) : menu > **Installer l'application**.
- iPhone (Safari) : **Partager > Sur l'écran d'accueil**.

## Mettre à jour
Envoyez les nouveaux fichiers avec les mêmes noms, attendez 2 minutes, fermez et rouvrez l'application.
Si l'ancienne version reste, changez `smart-gestion-v16` dans `sw.js` (v17, v18…).

## À savoir
- Internet est nécessaire pour lire et enregistrer les données.
- Un projet Supabase gratuit peut être mis en pause après une période sans activité : réactivez-le sur supabase.com.
- Faites régulièrement une sauvegarde : **Plus > Rapports** (CSV). Ces exports ne remplacent pas une sauvegarde complète de la base.

## Fichiers
| Fichier | Rôle |
|---|---|
| `index.html`, `styles.css` | Écrans et thème |
| `app.js` | Connexion et navigation |
| `stock.js` | Stock, entrées, fournisseurs, liste de courses |
| `atelier.js` | Sorties, retours, tableau de bord |
| `rapports.js` | Inventaire, exports, journal |
| `historique.js` | Détails cliquables |
| `planche.js` | Planche d'étiquettes (4 par page) |
| `defauts.js` | Pièces défectueuses |
| `graphique.js` | Graphiques des mouvements |
| `impression.js` | Fiches, étiquettes, aperçu et CSV |
| `config.js`, `manifest.json`, `sw.js`, `assets/` | Réglages, installation, cache, logos |
