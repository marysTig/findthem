-- FindThem — Supabase schema (direct-to-Supabase build)
-- Run this once in the Supabase dashboard → SQL Editor.
-- It creates the tables, row-level security, the signup trigger and the
-- credit-spending RPC used by the desktop app.

create extension if not exists "pgcrypto";

-- ─── profiles ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  email             text,
  full_name         text,
  company           text,
  country           text,
  plan              text not null default 'pro',
  plan_status       text not null default 'trial',
  trial_ends_at     timestamptz,
  credits_remaining integer not null default 1000,
  created_at        timestamptz not null default now()
);

-- ─── business catalogue (shared, not user-scoped) ────────────────────────────
create table if not exists public.businesses (
  id                  bigserial primary key,
  source              text not null,
  source_id           text not null,
  name                text not null,
  category_key        text,
  category_label      text,
  country             text,
  region              text,
  city                text,
  address             text,
  phone               text,
  email               text,
  website             text,
  latitude            double precision,
  longitude           double precision,
  source_url          text,
  quality_score       integer not null default 0,
  score_breakdown     jsonb,
  verification_status text not null default 'unverified',
  verification_note   text,
  last_verified_at    timestamptz,
  first_seen_at       timestamptz not null default now(),
  raw_json            jsonb,
  unique (source, source_id)
);

-- ─── searches ────────────────────────────────────────────────────────────────
create table if not exists public.searches (
  id            bigserial primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  label         text not null,
  country       text,
  region        text,
  cities        jsonb not null default '[]'::jsonb,
  categories    jsonb not null default '[]'::jsonb,
  keyword       text,
  filters       jsonb not null default '{}'::jsonb,
  provider      text not null,
  mode          text not null,
  results_count integer not null default 0,
  credits_spent integer not null default 0,
  notes         text,
  created_at    timestamptz not null default now()
);

create table if not exists public.search_businesses (
  search_id   bigint not null references public.searches(id) on delete cascade,
  business_id bigint not null references public.businesses(id) on delete cascade,
  score       integer not null default 0,
  primary key (search_id, business_id)
);

-- ─── saved leads / CRM ───────────────────────────────────────────────────────
create table if not exists public.saved_leads (
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  business_id bigint not null references public.businesses(id) on delete cascade,
  status      text not null default 'new',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, business_id)
);

create table if not exists public.lead_lists (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.lead_list_items (
  list_id       bigint not null references public.lead_lists(id) on delete cascade,
  saved_lead_id bigint not null references public.saved_leads(id) on delete cascade,
  primary key (list_id, saved_lead_id)
);

create table if not exists public.lead_notes (
  id            bigserial primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  saved_lead_id bigint not null references public.saved_leads(id) on delete cascade,
  body          text not null,
  created_at    timestamptz not null default now()
);

create table if not exists public.exports (
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  format      text not null,
  scope       text not null,
  scope_label text,
  leads_count integer not null,
  filename    text not null,
  provider    text,
  created_at  timestamptz not null default now()
);

create table if not exists public.credit_ledger (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  delta      integer not null,
  reason     text not null,
  search_id  bigint,
  created_at timestamptz not null default now()
);

create index if not exists idx_businesses_city on public.businesses(city);
create index if not exists idx_businesses_cat on public.businesses(category_key);
create index if not exists idx_saved_user on public.saved_leads(user_id);
create index if not exists idx_searches_user on public.searches(user_id);

-- ─── privileges ────────────────────────────────────────────────────────────
-- RLS decides which rows a user may touch; GRANT decides whether the PostgREST
-- roles may reach the table at all. Without these, every query fails with
-- 42501 "permission denied for table ...".
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on
  public.profiles,
  public.businesses,
  public.searches,
  public.search_businesses,
  public.saved_leads,
  public.lead_lists,
  public.lead_list_items,
  public.lead_notes,
  public.exports
  to authenticated;

-- the credit ledger is append-only from the app's point of view
-- (rows are written by spend_credits / the signup trigger, both SECURITY DEFINER)
grant select on public.credit_ledger to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- ─── row level security ──────────────────────────────────────────────────────
alter table public.profiles         enable row level security;
alter table public.businesses       enable row level security;
alter table public.searches         enable row level security;
alter table public.search_businesses enable row level security;
alter table public.saved_leads      enable row level security;
alter table public.lead_lists       enable row level security;
alter table public.lead_list_items  enable row level security;
alter table public.lead_notes       enable row level security;
alter table public.exports          enable row level security;
alter table public.credit_ledger    enable row level security;

-- profiles: each user reads and updates only their own row
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to authenticated with check (id = auth.uid());

-- businesses: the shared catalogue is readable and maintainable by signed-in users
drop policy if exists businesses_read on public.businesses;
create policy businesses_read on public.businesses for select to authenticated using (true);
drop policy if exists businesses_insert on public.businesses;
create policy businesses_insert on public.businesses for insert to authenticated with check (true);
drop policy if exists businesses_update on public.businesses;
create policy businesses_update on public.businesses for update to authenticated using (true) with check (true);

-- searches: owner only
drop policy if exists searches_own on public.searches;
create policy searches_own on public.searches for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- search_businesses: rows belong to the search that owns them
drop policy if exists search_businesses_own on public.search_businesses;
create policy search_businesses_own on public.search_businesses for all to authenticated
  using (exists (select 1 from public.searches s where s.id = search_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.searches s where s.id = search_id and s.user_id = auth.uid()));

-- saved leads: owner only
drop policy if exists saved_leads_own on public.saved_leads;
create policy saved_leads_own on public.saved_leads for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- lead lists: owner only
drop policy if exists lead_lists_own on public.lead_lists;
create policy lead_lists_own on public.lead_lists for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists lead_list_items_own on public.lead_list_items;
create policy lead_list_items_own on public.lead_list_items for all to authenticated
  using (
    exists (select 1 from public.lead_lists l where l.id = list_id and l.user_id = auth.uid())
    and exists (select 1 from public.saved_leads sl where sl.id = saved_lead_id and sl.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.lead_lists l where l.id = list_id and l.user_id = auth.uid())
    and exists (select 1 from public.saved_leads sl where sl.id = saved_lead_id and sl.user_id = auth.uid())
  );

drop policy if exists lead_notes_own on public.lead_notes;
create policy lead_notes_own on public.lead_notes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists exports_own on public.exports;
create policy exports_own on public.exports for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists credit_ledger_own on public.credit_ledger;
create policy credit_ledger_own on public.credit_ledger for select to authenticated using (user_id = auth.uid());

-- ─── new-user trigger ───────────────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, company, country, plan, plan_status, trial_ends_at, credits_remaining, created_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'company',
    new.raw_user_meta_data->>'country',
    coalesce(new.raw_user_meta_data->>'plan', 'pro'),
    'trial',
    now() + interval '14 days',
    1000,
    now()
  )
  on conflict (id) do nothing;

  insert into public.credit_ledger (user_id, delta, reason, created_at)
  values (new.id, 1000, 'Trial credits', now());

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─── credits ────────────────────────────────────────────────────────────────
-- Atomically spends credits for the signed-in user and writes the ledger row.
create or replace function public.spend_credits(p_amount integer, p_reason text, p_search bigint default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare remaining integer;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if p_amount is null or p_amount <= 0 then
    select credits_remaining into remaining from public.profiles where id = auth.uid();
    return coalesce(remaining, 0);
  end if;

  update public.profiles
     set credits_remaining = credits_remaining - p_amount
   where id = auth.uid() and credits_remaining >= p_amount
   returning credits_remaining into remaining;

  if remaining is null then
    raise exception 'NO_CREDITS';
  end if;

  insert into public.credit_ledger (user_id, delta, reason, search_id, created_at)
  values (auth.uid(), -p_amount, p_reason, p_search, now());

  return remaining;
end;
$$;

grant execute on function public.spend_credits(integer, text, bigint) to authenticated;
