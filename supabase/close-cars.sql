-- Ferme la table public.cars : accès ouvert retiré (anon, authenticated).
-- La table est vide et n'est utilisée par aucun code de l'application.
alter table public.cars enable row level security;
drop policy if exists "open access" on public.cars;
revoke all on table public.cars from anon, authenticated;
revoke all on table public.cars from public;
