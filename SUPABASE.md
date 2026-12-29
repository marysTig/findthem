# Backend Supabase

L'application parle directement à Supabase : Supabase Auth pour les comptes et
Postgres (PostgREST) avec des règles RLS pour les données. Le site et le desktop
utilisent le même projet Supabase.

```
src/supabase.js       client Supabase (URL publique + clé publiable)
src/api.js            accès aux données (Auth, PostgREST, RPC)
shared/categories.js  catégories et libellés communs
src/lib/scoring.js    score de qualité des leads
src/lib/catalog.js    catégories, plans et fonctions par plan
supabase/schema.sql   tables, RLS, trigger d'inscription, spend_credits()
supabase/admin.sql    rôle admin, policies et RPC de gestion
supabase/plan-base.sql  plan Base gratuit (basic, 10 crédits, sans expiration)
```

Les moteurs Google Places et Google Maps du desktop sont dans `desktop/providers/`.

## 1. Variables d'environnement

Dans `.env` (ignoré par git) :

```
VITE_SUPABASE_URL=https://<projet>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Ces deux valeurs sont publiques : elles sont incluses dans le build. Les secrets
(Google Places, SlickPay, service role Supabase) restent dans le worker du site.

## 2. Créer le schéma

Dans **Supabase → SQL Editor**, exécuter `supabase/schema.sql`, puis
`supabase/admin.sql`, puis `supabase/plan-base.sql` (et les autres fichiers
`supabase/*.sql` nécessaires : affiliate, marché du gros, grants).

`schema.sql` crée `profiles`, `businesses`, `searches`, `search_businesses`,
`saved_leads`, `lead_lists`, `lead_list_items`, `lead_notes`, `exports`,
`credit_ledger`, les règles RLS, le trigger `on_auth_user_created` et la fonction
`spend_credits(amount, reason, search_id)` qui débite les crédits et écrit le
journal.

`plan-base.sql` donne à chaque nouveau compte le plan **Base** (`basic`,
statut `active`, sans expiration) avec **10 crédits**. 1 lead = 5 crédits.

## 3. Espace administrateur

`supabase/admin.sql` ajoute la colonne `role` (`user` / `admin`), `is_admin()`,
les policies qui laissent un admin lire tous les comptes et données, les
fonctions `admin_set_user(...)`, `admin_set_role(...)` et `admin_overview()`, et
verrouille les colonnes sensibles de `profiles` (crédits, plan, rôle).

Désigner un administrateur :

```sql
update public.profiles set role = 'admin' where email = 'ton-adresse@exemple.com';
```

La page **Admin** apparaît alors dans la barre latérale.

## 4. Auth

Dans **Supabase → Authentication → Providers → Email** :

- garder email/mot de passe activé ;
- pour le desktop, désactiver **Confirm email** (sinon l'inscription ne renvoie
  pas de session) ;
- renseigner **Site URL** avec une adresse web pour la réinitialisation du mot de
  passe (`resetPasswordForEmail` ne marche pas depuis `file://`).

## 5. Paiement

Le paiement par carte CIB/Edahabia (DZD) passe par **SlickPay**, via le worker du
site (`site-worker/agent-fox-worker.js`) :

- `POST /api/slickpay/checkout` crée la facture SlickPay et écrit une ligne dans
  `slickpay_pending` (utilisateur, plan, facture) ;
- `POST /api/slickpay/verify` et `POST /api/slickpay/webhook` relisent la facture
  chez SlickPay, contrôlent le montant et l'utilisateur, puis appliquent le plan
  de façon idempotente (`apply_paid_invoice`) : plan, statut `active`, crédits,
  ligne `credit_ledger`.

Aucun paiement n'est simulé. Les tables `slickpay_invoices` et `slickpay_pending`
gardent la trace des factures.

## 6. Limites connues

- **Crédits** : débités par `spend_credits()` ; la clé publiable ne permet aucune
  action d'admin, donc aucune clé service role n'est dans le client.
- **Vérification de site et email public** : faite par le worker du site (test
  HTTP réel) ; rien n'est deviné.
- **Google Places** : appelé par le worker sur le web, ou par l'utilisateur dans le
  desktop.

## 7. Construire

```bash
npm install
npm run build          # Vite inclut l'URL et la clé Supabase
npm run build:win      # installateur
```

Reconstruire l'installateur après tout changement de `.env`, car les valeurs sont
incluses dans le build.
