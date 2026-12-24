# AGENT FOX — Fonctionnement complet

**Version :** 1.0.4  
**Date :** 23 décembre 2026  
**Produit :** AGENT FOX — plateforme de prospection B2B et marketing d'affiliation (marché algérien)  
**Site :** https://agent-fox-web-tw41ao.freebuff.site/

---

## 1. Présentation générale

AGENT FOX est une application web (et desktop Windows/macOS) qui aide les entreprises et les indépendants à :

- Trouver des prospects B2B (entreprises) par pays, région, ville et catégorie.
- Qualifier chaque prospect avec un score de qualité de 0 à 100.
- Organiser les prospects dans un espace CRM (leads sauvegardés, listes, statuts, notes).
- Exporter les données en CSV ou Excel.
- Faire du marketing d'affiliation (catalogue produits, commandes pour clients, commissions).
- Consulter le marché du gros en Algérie (groupes de produits, fournisseurs, contacts).
- Gérer les comptes, les crédits et les abonnements.

L'application est multi-utilisateurs. Chaque compte possède des crédits qui sont consommés lors des recherches de leads.

---

## 2. Architecture technique

### 2.1 Frontend

- React 18 + Vite (build web).
- Routage avec React Router (URL propres sur le web, routes hash sur desktop).
- Authentification via Supabase Auth (email/mot de passe).
- API navigateur dans `src/api.js` qui appelle les endpoints du worker/site.

### 2.2 Backend web (site worker)

- Cloudflare Worker (`site-worker/agent-fox-worker.js`) sert l'application et les API.
- Supabase (PostgreSQL) pour les données et l'authentification.
- Google Places API (proxy côté worker, clé secrète) pour les données d'entreprises.
- SlickPay (paiements par carte CIB/Edahabia en DZD) pour la facturation.

### 2.3 Backend desktop (optionnel)

- Serveur Bun + SQLite (`server/index.js`) pour la version desktop locale.
- Même interface React, données locales par utilisateur.

### 2.4 Applications

- Web : site public avec aperçu du tableau de bord à la racine.
- Desktop : application Electron pour Windows (installateur) et macOS.

---

## 3. Navigation et modules

L'application contient les modules suivants (menu latéral) :

| Module | Route | Description |
|---|---|---|
| Dashboard | `/app` | Vue d'ensemble : leads découverts, sauvegardés, recherches, crédits, activité récente |
| Find leads | `/app/search` | Recherche de prospects |
| My leads | `/app/leads` | Leads sauvegardés, listes, statuts, notes |
| Export my list | `/app/exports` | Historique des exports |
| Affiliate marketing — Catalogue produits | `/app/affiliate` | Catalogue de produits |
| Affiliate marketing — Mes commandes | `/app/affiliate/orders` | Commandes et commissions |
| Affiliate marketing — Formation affiliate | `/app/affiliate/formation` | Disponible (contenu en arabe) |
| Marché du gros — Marché algérien | `/app/marche-dz` | Groupes de produits en gros |
| Billing | `/app/billing` | Plans, crédits, paiement |
| Profile | `/app/profile` | Profil, mot de passe |
| Admin | `/app/admin` | Console d'administration (réservé aux admins) |

La racine `/` affiche un aperçu du tableau de bord pour les visiteurs ; toute action demande de se connecter ou de créer un compte.

---

## 4. Authentification et comptes

### 4.1 Inscription

- L'utilisateur crée un compte avec nom, email, mot de passe, entreprise et pays.
- Supabase Auth crée l'utilisateur.
- Le profil est créé avec **10 crédits bonus** (soit 2 leads gratuits, car 1 lead = 5 crédits).
- Le plan par défaut est `pro` en statut `trial`.

### 4.2 Connexion / déconnexion

- Connexion par email et mot de passe via Supabase Auth.
- Session maintenue ; rafraîchie à chaque changement de route.
- Déconnexion supprime la session.

### 4.3 Mot de passe oublié

- L'utilisateur saisit son email.
- Un lien de réinitialisation est généré (envoyé par email si SMTP configuré, sinon affiché dans l'interface).
- La page de réinitialisation permet de définir un nouveau mot de passe.

### 4.4 Profil

- Modification du nom, de l'entreprise, du pays.
- Changement de mot de passe (ancien + nouveau).

### 4.5 Comptes suspendus

- Un compte avec le statut `suspended` ne peut plus se connecter à l'espace de travail.

---

## 5. Découverte de leads (recherche)

### 5.1 Paramètres de recherche

- **Pays** (obligatoire si aucune région/ville).
- **Région / État** (optionnel).
- **Villes** (sélection multiple).
- **Catégories** (sélection multiple parmi les sous-catégories groupées).
- **Toutes les catégories** (terme large « entreprises »).
- **Autre catégorie** (texte libre).
- **Nombre de résultats** (10, 25, 50, 100, 200 selon le plan).
- **Filtres avancés** (Growth et plus) : site web, téléphone, email, score minimum.

### 5.2 Fournisseurs de données

| Fournisseur | Condition | Export commercial |
|---|---|---|
| Google Places API | Clé `GOOGLE_PLACES_API_KEY` définie | Oui |
| Google Maps (navigateur) | Pas de clé ; Playwright ouvre Edge/Chrome | Non (marqué) |
| Demo | Aucun moteur ne répond | Oui, mais données d'exemple marquées |

Avec `DATA_PROVIDER=auto`, les moteurs sont essayés dans l'ordre ; le premier qui renvoie des résultats gagne. Les enregistrements demo sont préfixés `[Demo]` et marqués dans l'interface et dans chaque ligne exportée.

### 5.3 Crédits

- 1 lead live = 5 crédits.
- Les crédits sont débités à la recherche.
- À 0 crédit, message : « Veuillez charger des crédits… » et blocage avec lien vers Billing.

### 5.4 Résultats

- Tableau triable/filtrable avec pagination.
- Sélection multiple, sauvegarde, suppression des doublons, export.
- Fiche détaillée (drawer) avec explication du score et vérification du site web.
- Source, statut de vérification, score, dernière vérification.

### 5.5 Vérification de site web

- Une vérification HTTP réelle (`POST /api/businesses/:id/verify`) est nécessaire pour revendiquer l'accessibilité d'un site. Rien n'est deviné.

---

## 6. Gestion des leads et listes

### 6.1 Leads sauvegardés

- Sauvegarde des leads depuis les résultats de recherche.
- Affichage : nom, catégorie, ville, téléphone, email, site, source, score, vérification.
- Statuts : nouveau / contacté / intéressé / converti.
- Notes privées par lead.
- Suppression.

### 6.2 Listes

- Création de listes nommées.
- Ajout/retrait de leads dans une liste.
- Renommage et suppression de liste.

### 6.3 Exports

- Export CSV ou XLSX des leads (par recherche ou sélection).
- Historique des exports avec attribution.
- Gating par plan : XLSX réservé aux plans Growth et plus.
- Filtres avancés et listes réservés aux plans Growth et plus.

---

## 7. Billing et crédits (SlickPay)

### 7.1 Plans

| Plan | Prix (DZD/mois) | Crédits | Leads équivalents |
|---|---|---|---|
| Starter | 5 000 | 100 | 20 |
| Growth | 10 000 | 300 | 60 |
| Pro | 20 000 | 1 000 | 200 |

Les prix sont en dinars algériens (DZD). Le paiement se fait par carte CIB/Edahabia via SlickPay.

### 7.2 Fonctionnalités par plan

- **Starter** : filtres de base, export CSV, recherches et leads privés.
- **Growth** : filtres avancés, export CSV + Excel, listes sauvegardées, historique des recherches.
- **Pro** : tout Growth + gestion des leads (statuts et notes), exports avancés, support prioritaire.

### 7.3 Parcours de paiement

1. L'utilisateur choisit un plan sur la page Billing.
2. Le navigateur appelle `/api/slickpay/checkout` avec le jeton d'accès.
3. Le worker crée une facture SlickPay (montant en DZD) et renvoie l'URL de paiement.
4. L'utilisateur est redirigé vers la page de paiement SlickPay (SATIM/CIB).
5. Au retour, le worker vérifie la facture via `GET` SlickPay avec la clé publique.
6. Vérifications : `completed === 1`, signature dans `meta_data`, `webhook_meta_data[0]` contient `user_id` et `plan`.
7. Si payé : mise à jour idempotente du profil (plan, statut `active`, crédits) + insertion dans `credit_ledger`.
8. Le webhook `/api/slickpay/webhook` déclenche aussi la vérification (la facture est toujours relue depuis SlickPay).

Aucun paiement n'est simulé : le plan change uniquement après confirmation par SlickPay.

### 7.4 Crédits

- Nouveau compte : 10 crédits (2 leads).
- 1 lead = 5 crédits.
- Les crédits sont journalisés dans `credit_ledger` (delta, raison).
- L'admin peut ajuster les crédits d'un compte.

---

## 8. Affiliate marketing

### 8.1 Catalogue produits

- Liste des produits actifs avec recherche et filtre par catégorie.
- Fiche produit : images, description, prix de base, référence, catégorie, sous-catégorie, disponibilité.

### 8.2 Commande pour un client

- L'affilié fixe son prix de vente (minimum = prix de base).
- Calcul automatique : total client = prix de vente × quantité + frais de livraison.
- Commission = (prix de vente − prix de base) × quantité.
- Frais de livraison payés par le client, hors commission.
- Choix de la wilaya et de la commune ; livraison en bureau ou à domicile avec tarifs selon la wilaya.
- Création de commande avec idempotence.

### 8.3 Suivi des commandes

- Statuts : nouvelle, confirmée, expédiée, livrée, annulée, retournée.
- Statuts de commission : en attente, validée, annulée.
- Détail de commande avec historique des événements.
- Annulation possible tant que la commande est « nouvelle ».
- Export CSV de toutes les commandes.

### 8.4 Administration affiliate

- Import du catalogue par CSV.
- Activation/désactivation de produits.
- Gestion des tarifs de livraison par wilaya.
- Suivi des commandes et commissions.
- Résumé et statistiques.

---

## 9. Marché du gros (marché algérien)

### 9.1 Consultation

- Liste des groupes de produits en gros avec recherche et filtre par catégorie.
- Chaque groupe : nom, description, fournisseur, wilaya, prix indicatif, téléphone, produits, lien.
- Détail dans une fenêtre modale avec tous les champs.

### 9.2 Administration

- Import des groupes par CSV.
- Gestion par l'admin.

---

## 10. Console d'administration

Réservée aux utilisateurs avec le rôle `admin`. Trois sections :

### 10.1 Leads

- **Overview** : métriques (comptes, plans actifs, recherches, leads, exports, crédits).
- **Users** : recherche, gestion du plan, du statut, des crédits, de la note interne, du rôle admin.
- **Searches** : toutes les recherches (200 dernières) avec usage de crédits ; suppression.
- **Catalogue** : tous les leads partagés ; recherche et suppression.
- **Exports** : tous les exports générés ; suppression.

### 10.2 Affiliate marketing

- Produits (import, activation).
- Formation affiliate : page de formation en arabe (`/app/affiliate/formation`), disponible.
- Commandes et paiements (suivi).

### 10.3 Marché du gros

- Import des groupes du marché algérien.

---

## 11. Dashboard

- Leads découverts, sauvegardés, recherches, crédits.
- Recherches et exports récents.
- Pipeline.
- Plan actuel avec prix en DZD.

---

## 12. Score de qualité des leads (0–100)

| Facteur | Points |
|---|---|
| Catégorie correspond à la sélection | 25 |
| Emplacement correspond à la sélection | 25 |
| Site web renseigné | 10 |
| Site web accessible (vérifié par un test) | 10 |
| Téléphone public | 10 |
| Email public | 10 |
| Vérifié dans les 180 derniers jours | 10 |

La décomposition est renvoyée avec chaque lead et affichée dans la fiche. Les champs manquants valent zéro ; rien n'est deviné.

---

## 13. Modèle de données

Tables principales (Supabase / SQLite) :

- `users`, `sessions`, `profiles` (plan, statut, crédits, rôle admin).
- `subscriptions`, `credit_ledger` (journal des crédits).
- `searches`, `businesses`, `search_businesses`.
- `saved_leads`, `lead_lists`, `lead_list_items`, `lead_notes`.
- `exports`, `providers`, `geo_cache`.
- Affiliate : `affiliate_products`, `affiliate_orders`, `affiliate_order_events`, `delivery_rates`.
- Marché : `marche_groups`.

Toutes les lignes appartenant à un utilisateur sont filtrées par `user_id` dans chaque requête.

---

## 14. Sécurité et configuration

### 14.1 Secrets côté serveur

- Les clés API (Google Places, SlickPay, Supabase service role) restent côté serveur.
- Le navigateur ne voit jamais la clé SlickPay.
- Origine vérifiée (`sameOrigin`) pour les endpoints sensibles.

### 14.2 Variables d'environnement principales

- `GOOGLE_PLACES_API_KEY`
- `GOOGLE_MAPS_CHANNELS`, `GOOGLE_MAPS_HEADLESS`, `GOOGLE_MAPS_DETAIL_MAX`
- `SLICKPAY_PUBLIC_KEY`, `SLICKPAY_WEBHOOK_SIGNATURE`
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `APP_ORIGIN` / origine du site
- `UPLOAD_TOKEN` (upload de l'installateur)

### 14.3 Paiements

- Pas de simulation. Le plan change uniquement après confirmation SlickPay.
- Idempotence : le numéro de facture est écrit dans le ledger et vérifié avant tout changement.

---

## 15. Applications desktop et web

- **Web** : site public, aperçu du tableau de bord à la racine, actions demandent la connexion.
- **Desktop** : application Electron (Windows/macOS) avec mises à jour automatiques.
- L'installateur Windows est servi depuis le bucket R2 du site avec support des plages (téléchargement reprenable).

---

## 16. Glossaire

- **Lead** : prospect entreprise.
- **Crédit** : unité de consommation pour les recherches (5 crédits = 1 lead).
- **Plan** : Starter / Growth / Pro.
- **Wilaya** : division administrative algérienne (utilisée pour la livraison).
- **DZD** : dinar algérien.
- **SlickPay** : prestataire de paiement par carte CIB/Edahabia.
- **Demo** : données d'exemple, jamais des données tierces.

---

*Document généré pour AGENT FOX v1.0.4 — 23 décembre 2026.*
