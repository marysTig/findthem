-- AGENT FOX — Marché du gros : marché algérien
-- Groupes importés par l'admin depuis un fichier CSV (glisser-déposer).
-- À exécuter une fois dans Supabase → SQL Editor, APRÈS admin.sql.
-- Réexécutable sans risque (table if not exists, policies recréées).

create table if not exists public.marche_groups (
  id          bigserial primary key,
  name        text not null unique,
  category    text,
  description text,
  image       text,
  price       numeric(12,2) check (price is null or price >= 0),
  supplier    text,
  phone       text,
  link        text,
  wilaya      text,
  items       jsonb not null default '[]'::jsonb,
  extra       jsonb not null default '{}'::jsonb,
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Lien direct du groupe (WhatsApp, Telegram…), ajouté après la première version.
alter table public.marche_groups add column if not exists link text;

create index if not exists idx_marche_groups_active on public.marche_groups(is_active);
create index if not exists idx_marche_groups_category on public.marche_groups(category);
create index if not exists idx_marche_groups_name on public.marche_groups(name);

create or replace function public.marche_groups_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists marche_groups_touch on public.marche_groups;
create trigger marche_groups_touch
  before update on public.marche_groups
  for each row execute function public.marche_groups_touch();

-- Privilèges : lecture pour les comptes connectés, écriture admin (RLS).
grant select on public.marche_groups to authenticated;
grant insert, update, delete on public.marche_groups to authenticated;
grant usage, select on all sequences in schema public to authenticated;

alter table public.marche_groups enable row level security;

-- Un utilisateur ne voit que les groupes actifs ; l'admin voit tout.
drop policy if exists marche_groups_read on public.marche_groups;
create policy marche_groups_read on public.marche_groups for select to authenticated
  using (is_active or public.is_admin());

drop policy if exists marche_groups_admin on public.marche_groups;
create policy marche_groups_admin on public.marche_groups for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
