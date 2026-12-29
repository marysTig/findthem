# AGENT FOX

Plateforme de prospection B2B et de marketing d'affiliation pour le marché algérien :
recherche d'entreprises, score de qualité, gestion des leads, exports, catalogue et commandes
d'affiliation, marché du gros, facturation en dinars (DZD).

Application web (React + Vite), application desktop Electron (Windows/macOS) et console
d'administration.

- Site web : https://agent-fox-web-tw41ao.freebuff.site/
- Installateur Windows servi depuis le site (`/downloads/AGENT FOX-Setup-<version>.exe`)

## Architecture

| Partie | Emplacement | Rôle |
| --- | --- | --- |
| Application React | `src/` | Pages, routes, `src/api.js` (accès Supabase Auth + PostgREST avec RLS) |
| Catalogue partagé | `shared/` | Catégories et libellés communs |
| Worker du site | `site-worker/agent-fox-worker.js` | Sert le site (`web-dist/`), proxy Google Places, email public, SlickPay (checkout, verify, webhook), téléchargement de l'installateur, upload R2 |
| Base de données | Supabase (PostgreSQL) | Schéma dans `supabase/schema.sql`, RLS activée |
| Desktop | `desktop/` | Processus principal Electron, pont sécurisé, moteurs Google Places et Google Maps |
| Scripts | `scripts/` | Build web, build installateur, upload R2 |

Le navigateur appelle Supabase directement avec la clé publiqable ; les secrets (Google Places,
SlickPay, service role Supabase) restent dans le worker.

## Lancer en local

```bash
npm install
npm run dev:web     # http://127.0.0.1:5173
npm run build       # build web dans dist/
```

Variables publiques dans `.env` : `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`.

## Déploiement

```bash
npm run build:official   # construit web-dist/ et /downloads/version.json (signé)
```

Le déploiement envoie `web-dist/` et le worker avec le manifeste `site.deploy.web.json`.
Secrets du worker : `GOOGLE_PLACES_API_KEY`, `SLICKPAY_PUBLIC_KEY`, `SLICKPAY_WEBHOOK_SIGNATURE`,
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `UPLOAD_TOKEN`, plus le bucket R2 `FILES`.

Installateur Windows : `npm run build:win` (sortie `release/AGENT FOX-Setup-<version>.exe`), puis
`bun run scripts/upload-installer.mjs` vers le bucket R2. Une nouvelle version = un changement de
`version` dans `package.json`, puis rebuild et upload.

## Plans et paiements

| Plan | Prix (DZD/mois) | Crédits | Leads |
| --- | --- | --- | --- |
| Base | 0 (gratuit, sans expiration) | 10 | 2 |
| Starter | 5 000 | 100 | 20 |
| Growth | 10 000 | 300 | 60 |
| Pro | 20 000 | 1 000 | 200 |

1 lead = 5 crédits. Un nouveau compte reçoit 10 crédits et le plan `basic` (Base).

Paiement par carte CIB/Edahabia via **SlickPay** :

1. `POST /api/slickpay/checkout` crée la facture SlickPay et enregistre l'utilisateur et le plan
   dans `slickpay_pending`.
2. Au retour sur la page Billing, le site appelle `POST /api/slickpay/verify`.
3. Le worker relit la facture chez SlickPay (`completed` à la racine ou dans les données internes)
   et contrôle le montant (prix du plan), l'utilisateur et la signature webhook si elle est
   configurée.
4. Si payé : application idempotente (`apply_paid_invoice`) — plan, statut `active`, crédits,
   ligne `credit_ledger` — puis la ligne en attente est supprimée.
5. `POST /api/slickpay/webhook` fait la même vérification.

Aucun paiement n'est simulé : le plan change uniquement après confirmation SlickPay.

## Fonctionnalités

- Auth : inscription, connexion, mot de passe oublié, profil, changement de mot de passe.
- Découverte : pays, région, villes, catégories, filtres avancés, nombre de résultats selon le plan.
- Résultats : tri, pagination, sélection, sauvegarde, export CSV/XLSX, fiche avec score.
- Leads : listes, statuts, notes privées.
- Affiliate marketing : catalogue produits, commandes clients, commissions, formation.
- Marché du gros : groupes de produits, fournisseurs, contacts.
- Admin : comptes, plans, crédits, recherches, exports, catalogue, affiliate, marché du gros.
- Facturation : page Billing, plans en DZD, crédits.

## Données et sécurité

Tables Supabase : `profiles`, `credit_ledger`, `searches`, `businesses`, `search_businesses`,
`saved_leads`, `lead_lists`, `lead_list_items`, `lead_notes`, `exports`, `slickpay_invoices`,
`slickpay_pending`, `affiliate_products`, `affiliate_orders`, `affiliate_order_events`,
`delivery_rates`, `wilayas`, `communes`, `marche_groups`.

Toutes les tables sont protégées par RLS : chaque utilisateur ne voit que ses lignes. Les emails
collectés sont publics uniquement ; aucune donnée n'est inventée.

## Tests

- `npm test` — score de qualité des leads (`scripts/test-scoring.mjs`).
- `npm run test:affiliate` — parcours commande affiliate (`scripts/test-affiliate-e2e.mjs`, crée puis supprime ses comptes de test).

## Documentation

- [`AGENT_FOX_FONCTIONNEMENT.md`](AGENT_FOX_FONCTIONNEMENT.md) — fonctionnement complet du produit.
- [`SUPABASE.md`](SUPABASE.md) — accès direct à Supabase et limites connues.
- [`DESKTOP.md`](DESKTOP.md) — application desktop, build, mise à jour et publication de l'installateur.
