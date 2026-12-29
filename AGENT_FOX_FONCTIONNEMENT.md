# AGENT FOX — Fonctionnement complet

**Version :** 1.0.6  
**Date :** 29 décembre 2026  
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

- Cloudflare Worker (`site-worker/agent-fox-worker.js`) sert l'application (`web-dist/`) et les API.
- Supabase (PostgreSQL + Auth + RLS) pour les données et l'authentification ; le navigateur appelle Supabase directement avec la clé publique.
- Google Places API (proxy côté worker, clé secrète) pour la recherche d'entreprises.
- SlickPay (paiements par carte CIB/Edahabia en DZD) pour la facturation.
- Bucket R2 pour l'installateur Windows (`/downloads/…exe`).

### 2.3 Application desktop

- Electron (`desktop/main.js`) avec la même interface React et un pont sécurisé (`desktop/preload.cjs`).
- Moteurs de recherche dans `desktop/providers/` (Google Places, Google Maps dans le navigateur).
- Mises à jour automatiques vérifiées par signature (clé Ed25519).
- Aucun serveur local : l'application utilise les mêmes API que le site.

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
- Le plan par défaut est `basic` (plan Base gratuit, sans expiration) en statut `active`.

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

### 5.2 Source des données

- **Web (worker)** : Google Places API via `/api/search` ; la clé `GOOGLE_PLACES_API_KEY` reste secrète côté worker. Aucune donnée de démonstration n'est générée.
- **Desktop** : Google Places avec la clé de l'utilisateur ou le moteur Google Maps dans le navigateur (`desktop/providers/`).
- Les emails sont collectés seulement s'ils sont publics ; rien n'est inventé.

### 5.3 Crédits

- 1 lead live = 5 crédits.
- Les crédits sont débités à la recherche.
- À 0 crédit, message : « Veuillez charger des crédits… » et blocage avec lien vers Billing.

### 5.4 Résultats

- Tableau triable/filtrable avec pagination.
- Sélection multiple, sauvegarde, suppression des doublons, export.
- Fiche détaillée (drawer) avec explication du score et vérification du site web.
- Source, statut de vérification, score, dernière vérification.

### 5.5 Vérification de site web et email

- La vérification passe par le worker (`POST /api/leads/verify`) : test HTTP réel avant de déclarer un site accessible. Rien n'est deviné.
- L'email public est recherché par le worker (`POST /api/website/email`) sur le site de l'entreprise et enregistré seulement s'il est public.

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
| Base | 0 (gratuit) | 10 | 2 |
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
5. Lors du checkout, le worker enregistre l'utilisateur et le plan dans `slickpay_pending` (source de vérité). Au retour sur Billing, le site appelle `/api/slickpay/verify` ; le worker relit la facture chez SlickPay (`completed` à la racine ou dans les données internes).
6. Contrôles : montant = prix du plan, utilisateur = utilisateur connecté, signature webhook si elle est présente et configurée. Si l'identifiant de facture manque, le worker vérifie les factures en attente du compte des dernières 24 h.
7. Si payé : application idempotente (`apply_paid_invoice`) — plan, statut `active`, crédits, ligne `credit_ledger` — puis la ligne en attente est supprimée.
8. Le webhook `/api/slickpay/webhook` fait la même vérification (la facture est toujours relue depuis SlickPay).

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
- Panier : ajout de plusieurs produits, quantité et prix de vente par ligne. Le panier reste sur l'appareil jusqu'à la commande.

### 8.2 Commande pour un client

- L'affilié fixe son prix de vente (minimum = prix de base).
- Calcul automatique : total client = prix de vente × quantité + frais de livraison.
- Commission = (prix de vente − prix de base) × quantité.
- Frais de livraison payés par le client, hors commission.
- Choix de la wilaya et de la commune ; livraison en bureau ou à domicile avec tarifs selon la wilaya.
- Création de commande avec idempotence.
- Commande panier : plusieurs produits dans une seule commande, une seule livraison, commission cumulée.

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

Tables principales (Supabase / PostgreSQL, schéma dans `supabase/schema.sql`) :

- `profiles` (plan, statut, crédits, rôle admin).
- `credit_ledger` (journal des crédits).
- `searches`, `businesses`, `search_businesses`.
- `saved_leads`, `lead_lists`, `lead_list_items`, `lead_notes`.
- `exports`.
- Paiement : `slickpay_invoices`, `slickpay_pending`.
- Affiliate : `affiliate_products`, `affiliate_orders`, `affiliate_order_events`, `delivery_rates`, `wilayas`, `communes`.
- Marché : `marche_groups`.

Toutes les lignes appartenant à un utilisateur sont filtrées par `user_id` dans chaque requête.

---

## 14. Sécurité et configuration

### 14.1 Secrets côté serveur

- Les clés API (Google Places, SlickPay, Supabase service role) restent côté serveur.
- Le navigateur ne voit jamais la clé SlickPay.
- Origine vérifiée (`sameOrigin`) pour les endpoints sensibles.
- RLS activée sur toutes les tables : chaque utilisateur ne voit que ses propres lignes. La table inutilisée `cars` a été supprimée.

### 14.2 Variables d'environnement principales

Secrets du worker (site) :
- `GOOGLE_PLACES_API_KEY`
- `SLICKPAY_PUBLIC_KEY`, `SLICKPAY_WEBHOOK_SIGNATURE`
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `UPLOAD_TOKEN` (upload de l'installateur)

Variables publiques du navigateur (`.env`) :
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_PAYMENT_CONTACT_EMAIL`

Desktop : `GOOGLE_PLACES_API_KEY` (facultatif) ou la clé enregistrée dans les réglages ; `GOOGLE_MAPS_CHANNELS`, `GOOGLE_MAPS_HEADLESS`, `GOOGLE_MAPS_DETAIL_MAX` pour le moteur Google Maps.

### 14.3 Paiements

- Pas de simulation. Le plan change uniquement après confirmation SlickPay.
- Idempotence : le numéro de facture est écrit dans le ledger et vérifié avant tout changement.

---

## 15. Applications desktop et web

- **Web** : site public, aperçu du tableau de bord à la racine, actions demandent la connexion.
- **Desktop** : application Electron (Windows/macOS), version actuelle 1.0.6, avec mises à jour automatiques signées (clé Ed25519).
- L'installateur Windows est servi depuis le bucket R2 du site avec support des plages (téléchargement reprenable). Le fichier `/downloads/version.json` est signé avec la clé de mise à jour.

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

*Document généré pour AGENT FOX v1.0.6 — 29 décembre 2026.*
