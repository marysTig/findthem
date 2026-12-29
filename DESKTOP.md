# AGENT FOX Desktop

L'application Windows/macOS est une application Electron. L'interface est la même
application React que le site (dossier `src/`), avec en plus une fenêtre native,
un écran de démarrage et les mises à jour signées.

```
desktop/main.js          processus principal Electron (fenêtres, menu, mises à jour, self-test)
desktop/preload.cjs      pont isolé (window.findthem)
desktop/splash.html      écran de démarrage
desktop/providers/       moteurs Google Places et Google Maps (navigateur sans tête)
build/icon.png|ico       icône de l'application
electron-builder.yml     configuration de l'installateur
scripts/build-win.mjs    lance la construction Windows (archive l'ancien installateur avant)
scripts/upload-installer.mjs  envoie l'installateur dans le bucket R2 du site
```

## Authentification

L'application parle directement à Supabase (Auth + PostgREST). Il n'y a aucun
serveur local. La session est gardée par le client Supabase dans le stockage de
l'application. Le jeton enregistré par le pont (`findthem:set-token`) est chiffré
par le trousseau du système (`safeStorage`) dans `%APPDATA%/AGENT FOX/settings.json`.

## Recherche et vérification

- La recherche live et la vérification passent par le worker du site officiel
  (`/api/search`, `/api/leads/verify`, `/api/website/email`). Le processus
  principal fait l'appel (`findthem:server-post`) pour éviter les limites CORS
  depuis `file://`.
- Moteur 1 : Google Places API, avec la clé de l'utilisateur (enregistrée chiffrée
  dans les réglages) ou `GOOGLE_PLACES_API_KEY` en développement.
- Moteur 2 : Google Maps lu dans le navigateur installé (Edge ou Chrome) avec
  `playwright-core`. Seul le texte visible est enregistré ; rien n'est inventé.

## Construire

```bash
npm install
npm run build         # build de l'interface dans dist/
npm run pack:dir      # application non empaquetée dans release/win-unpacked
npm run build:win     # installateur Windows → release/AGENT FOX-Setup-<version>.exe
npm run build:mac     # DMG macOS (à lancer sur un Mac)
```

`scripts/build-win.mjs` déplace l'ancien installateur dans
`release/archive/<horodatage>/` avant de construire, puis réessaie si Windows
ou l'antivirus garde un fichier verrouillé.

## Publier une version

Une nouvelle version = changer `version` dans `package.json`, puis :

```bash
npm run build:win
SITE_URL=https://agent-fox-web-tw41ao.freebuff.site UPLOAD_TOKEN=<secret> \
  node scripts/upload-installer.mjs
node scripts/build-official-site.mjs   # web-dist/ + /downloads/version.json signé
```

Le manifeste `/downloads/version.json` contient `version`, `sha256` et une
signature Ed25519 faite avec `.update-signing-key.pem` (clé privée hors dépôt).
La clé publique est dans `desktop/main.js`. L'application refuse une mise à jour
dont la signature ou le `sha256` ne correspondent pas.

## Self-test

L'application empaquetée a un test sans fenêtre qui charge l'interface, vérifie
le pont et parcourt les routes principales :

```bash
FINDTHEM_API_URL=https://agent-fox-web-tw41ao.freebuff.site \
  "./release/win-unpacked/AGENT FOX.exe" --self-test --screenshot-dir=artifacts/screenshots
```

Il affiche une ligne `FINDTHEM_SELFTEST {...}` et sort avec un code non nul en cas
d'échec.

## Signature du code

L'installateur Windows n'est pas signé aujourd'hui : Windows affiche « Windows
protected your PC ». L'utilisateur clique sur **More info → Run anyway**, ou
débloque le fichier dans Propriétés.

Pour signer, il faut un certificat de signature de code exporté en `.pfx` :

```bash
CSC_LINK=/chemin/cert.pfx CSC_KEY_PASSWORD=… npm run build:win
```

`electron-builder` signe l'exécutable et l'installateur. Ne jamais commiter le
`.pfx`, sa version base64 ni le mot de passe (`.secrets/` est ignoré par git).

Pour macOS (sur un Mac) : certificat **Developer ID Application** en `.p12`,
puis `npx electron-builder --mac dmg --config.mac.notarize=true` avec `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD` et `APPLE_TEAM_ID`. Le workflow
`.github/workflows/desktop-release.yml` construit les deux systèmes sur un tag `v*`.
