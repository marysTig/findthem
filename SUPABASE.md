# Supabase backend

The desktop app talks **directly** to Supabase: Supabase Auth for accounts and
Postgres (PostgREST) with row-level security for all data. There is no custom
API server in the packaged app.

```
src/supabase.js      Supabase client (public URL + publishable key)
src/api.js           Supabase-backed implementation of the /api/* contract
src/lib/providers.js Google Places + Google Maps discovery and demo fallback
src/lib/scoring.js   Lead quality scoring
src/lib/catalog.js   Categories, plans, feature gating
supabase/schema.sql  Tables, RLS policies, signup trigger, spend_credits()
supabase/admin.sql   Rôle admin, policies et RPC de gestion (à exécuter après)
```

## 1. Configure the environment

`.env` (already populated, git-ignored):

```
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

`vite.config.js` sets `envPrefix: ['VITE_', 'NEXT_PUBLIC_']` so both names work.
These values are public by design (they ship inside the app).

## 2. Create the schema

Open **Supabase → SQL Editor**, paste `supabase/schema.sql`, and run it.
It creates:

- `profiles`, `businesses`, `searches`, `search_businesses`, `saved_leads`,
  `lead_lists`, `lead_list_items`, `lead_notes`, `exports`, `credit_ledger`
- row-level security so every user only ever sees their own searches, lists,
  notes and exports, while the business catalogue is shared
- the `on_auth_user_created` trigger that gives each new account a 14-day Pro
  trial with 1,000 credits
- `spend_credits(amount, reason, search_id)`, which deducts credits atomically
  and writes the ledger row

## 2b. Espace administrateur

Après `schema.sql`, exécute `supabase/admin.sql` dans le SQL Editor. Il ajoute :

- une colonne `role` (`user` / `admin`) sur `profiles`, et la fonction `is_admin()`
- les policies RLS qui donnent à un admin la lecture de tous les comptes,
  recherches, leads sauvegardés, notes, exports et du journal de crédits, ainsi
  que la suppression des recherches, leads et exports
- `admin_set_user(...)` (plan, statut, crédits, note interne, avec écriture au
  journal de crédits), `admin_set_role(...)` et `admin_overview()`
- un verrouillage des colonnes de `profiles` : un utilisateur ne peut plus
  écrire ses propres crédits, son plan ou son rôle depuis l'app

Puis désigne ton compte comme administrateur :

```sql
update public.profiles set role = 'admin' where email = 'ton-adresse@exemple.com';
```

La page **Admin** apparaît alors dans la barre latérale de l'application
(utilisateurs, crédits, plans, statuts, recherches, catalogue, exports).

## 3. Auth settings

In **Supabase → Authentication → Providers → Email**:

- Keep email/password enabled.
- For the smoothest desktop experience, turn **Confirm email** off. With it on,
  signup returns no session and the app asks the user to confirm before signing in.
- Password reset uses `resetPasswordForEmail`; set the **Site URL** redirect to a
  URL the app can open (password reset does not work from a `file://` origin).

## 4. Build

```bash
npm install
npm run build          # Vite inlines the Supabase URL/key
npm run build:win      # installer
```

Rebuild the installer after changing `.env`, because the values are baked into
the bundle at build time.

## What changed vs. the Bun server

| Before | Now |
| --- | --- |
| `bun server/index.js` with SQLite | Supabase Postgres over PostgREST |
| Session tokens in the OS keychain | Supabase session in local storage, refreshed automatically |
| Search executed server-side | Google Places called from the renderer, results written to Postgres |
| Exports streamed by the server | CSV/XLSX generated in the renderer, then downloaded |

## Known limits of the direct-to-Supabase model

- **Credits** are enforced by `spend_credits()`; the publishable key cannot be
  used for admin actions, so no service-role key is shipped.
- **Website verification** is a reachability check only: browsers cannot read the
  HTTP status of a cross-origin site.
- **Exports** refuse demo rows (they are samples, not real businesses) and keep
  the source and licence column for every lead.
- **Payment** is not connected; `POST /api/billing/checkout` always answers
  `503 pending_configuration` and never simulates a charge.
- **Google Places** must be reachable from the user's network and allow browser
  requests. If they are blocked, the app falls back to clearly labelled demo rows.
