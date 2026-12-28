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
  plan              text not null default 'basic',
  plan_status       text not null default 'active',
  trial_ends_at     timestamptz,
  credits_remaining integer not null default 10,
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

grant select, insert on public.profiles to authenticated;

grant select, insert, update, delete on
  public.searches,
  public.lead_lists,
  public.lead_list_items,
  public.lead_notes,
  public.exports
  to authenticated;

-- the shared catalogue and the search links are written only by the server
-- (SECURITY DEFINER functions / service_role)
grant select on public.businesses to authenticated;
grant select on public.search_businesses to authenticated;

-- saved leads: rows are inserted by finalize_search / save_leads; the app may
-- only change the status and the timestamp, never business_id or user_id
grant select, delete on public.saved_leads to authenticated;
grant update (status, updated_at) on public.saved_leads to authenticated;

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

-- businesses: the shared catalogue is written only by the server (SECURITY
-- DEFINER functions / service_role). A user can read only businesses that are
-- linked to one of their searches or saved leads.
drop policy if exists businesses_read on public.businesses;
create policy businesses_read on public.businesses for select to authenticated
  using (
    exists (
      select 1 from public.search_businesses sb
      join public.searches s on s.id = sb.search_id
      where sb.business_id = businesses.id and s.user_id = auth.uid()
    )
    or exists (
      select 1 from public.saved_leads sl
      where sl.business_id = businesses.id and sl.user_id = auth.uid()
    )
  );
drop policy if exists businesses_insert on public.businesses;
drop policy if exists businesses_update on public.businesses;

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
    'basic',
    'active',
    null,
    10,
    now()
  )
  on conflict (id) do nothing;

  insert into public.credit_ledger (user_id, delta, reason, created_at)
  values (new.id, 10, 'Base plan credits', now());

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

-- ─── server-side search finalisation (atomic: save + credit debit) ─────────
-- The browser never writes businesses or spends credits directly. It sends the
-- scored businesses here; this function upserts them, links them to the search,
-- saves new leads and debits credits in one transaction. Already-saved leads
-- are not billed again. Plan limits and expiry are enforced here.
create or replace function public.finalize_search(
  p_user_id uuid,
  p_label text,
  p_country text,
  p_region text,
  p_cities jsonb,
  p_categories jsonb,
  p_keyword text,
  p_filters jsonb,
  p_provider text,
  p_mode text,
  p_notes text,
  p_businesses jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := p_user_id;
  v_profile public.profiles;
  v_max integer;
  v_item jsonb;
  v_business_id bigint;
  v_search_id bigint;
  v_new_count integer := 0;
  v_total integer := 0;
  v_cost integer := 0;
  v_already boolean;
  v_remaining integer;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;

  select * into v_profile from public.profiles where id = v_user for update;
  if not found then raise exception 'PROFILE_NOT_FOUND'; end if;

  if v_profile.trial_ends_at is not null and v_profile.trial_ends_at < now() then
    update public.profiles set plan_status = 'expired' where id = v_user and plan_status <> 'expired';
    raise exception 'PLAN_EXPIRED';
  end if;

  v_max := case v_profile.plan when 'pro' then 500 when 'growth' then 300 else 100 end;

  if p_businesses is null or jsonb_typeof(p_businesses) <> 'array' then
    p_businesses := '[]'::jsonb;
  end if;
  if jsonb_array_length(p_businesses) > v_max then
    raise exception 'PLAN_LIMIT';
  end if;

  insert into public.searches (user_id, label, country, region, cities, categories, keyword, filters, provider, mode, results_count, credits_spent, notes)
  values (v_user, coalesce(p_label,'Search'), p_country, p_region, coalesce(p_cities,'[]'::jsonb), coalesce(p_categories,'[]'::jsonb), p_keyword, coalesce(p_filters,'{}'::jsonb), coalesce(p_provider,'google_places'), coalesce(p_mode,'live'), 0, 0, p_notes)
  returning id into v_search_id;

  for v_item in select value from jsonb_array_elements(p_businesses)
  loop
    v_total := v_total + 1;
    insert into public.businesses (
      source, source_id, name, category_key, category_label, country, region, city, address, phone, email, website, latitude, longitude, source_url, quality_score, score_breakdown, verification_status, verification_note, last_verified_at, raw_json
    ) values (
      v_item->>'source', v_item->>'source_id', coalesce(v_item->>'name',''), v_item->>'category_key', v_item->>'category_label', v_item->>'country', v_item->>'region', v_item->>'city', v_item->>'address', v_item->>'phone', v_item->>'email', v_item->>'website',
      nullif(v_item->>'latitude','')::double precision, nullif(v_item->>'longitude','')::double precision, v_item->>'source_url', coalesce(nullif(v_item->>'quality_score','')::integer, 0), v_item->'score_breakdown', coalesce(v_item->>'verification_status','unverified'), v_item->>'verification_note',
      nullif(v_item->>'last_verified_at','')::timestamptz, v_item->'raw_json'
    )
    on conflict (source, source_id) do update set
      name = excluded.name,
      category_key = excluded.category_key,
      category_label = excluded.category_label,
      country = excluded.country,
      region = excluded.region,
      city = excluded.city,
      address = excluded.address,
      phone = excluded.phone,
      email = excluded.email,
      website = excluded.website,
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      source_url = excluded.source_url,
      quality_score = excluded.quality_score,
      score_breakdown = excluded.score_breakdown,
      verification_status = excluded.verification_status,
      verification_note = excluded.verification_note,
      last_verified_at = excluded.last_verified_at,
      raw_json = excluded.raw_json
    returning id into v_business_id;

    insert into public.search_businesses (search_id, business_id, score)
    values (v_search_id, v_business_id, coalesce((v_item->>'quality_score')::integer, 0))
    on conflict (search_id, business_id) do nothing;

    select exists (select 1 from public.saved_leads where user_id = v_user and business_id = v_business_id) into v_already;
    if not v_already then
      v_new_count := v_new_count + 1;
    end if;

    insert into public.saved_leads (user_id, business_id, status, created_at, updated_at)
    values (v_user, v_business_id, 'new', now(), now())
    on conflict (user_id, business_id) do nothing;
  end loop;

  v_cost := v_new_count * 5;
  if v_cost > 0 then
    update public.profiles
       set credits_remaining = credits_remaining - v_cost
     where id = v_user and credits_remaining >= v_cost
     returning credits_remaining into v_remaining;
    if v_remaining is null then
      raise exception 'NO_CREDITS';
    end if;
  else
    v_remaining := v_profile.credits_remaining;
  end if;

  update public.searches
     set results_count = v_total, credits_spent = v_cost
   where id = v_search_id;

  if v_cost > 0 then
    insert into public.credit_ledger (user_id, delta, reason, search_id, created_at)
    values (v_user, -v_cost, 'Search credits (' || coalesce(p_label,'Search') || ')', v_search_id, now());
  end if;

  return jsonb_build_object(
    'search_id', v_search_id,
    'results_count', v_total,
    'new_leads', v_new_count,
    'credits_spent', v_cost,
    'credits_remaining', v_remaining
  );
end;
$$;

revoke all on function public.finalize_search(uuid, text, text, text, jsonb, jsonb, text, jsonb, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_search(uuid, text, text, text, jsonb, jsonb, text, jsonb, text, text, text, jsonb) to service_role;

-- ─── save leads (own businesses only) ───────────────────────────────────────
create or replace function public.save_leads(p_business_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id bigint;
  v_added integer := 0;
  v_total integer;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;

  select count(*) into v_total from public.saved_leads where user_id = v_user;
  if p_business_ids is null or array_length(p_business_ids, 1) is null then
    return jsonb_build_object('added', 0, 'total', v_total);
  end if;
  if array_length(p_business_ids, 1) > 500 then
    raise exception 'TOO_MANY';
  end if;

  for v_id in select distinct unnest(p_business_ids) loop
    if exists (
      select 1 from public.search_businesses sb
      join public.searches s on s.id = sb.search_id
      where sb.business_id = v_id and s.user_id = v_user
    ) or exists (
      select 1 from public.saved_leads sl
      where sl.business_id = v_id and sl.user_id = v_user
    ) then
      insert into public.saved_leads (user_id, business_id, status, created_at, updated_at)
      values (v_user, v_id, 'new', now(), now())
      on conflict (user_id, business_id) do nothing;
      if found then
        v_added := v_added + 1;
      end if;
    end if;
  end loop;

  select count(*) into v_total from public.saved_leads where user_id = v_user;
  return jsonb_build_object('added', v_added, 'total', v_total);
end;
$$;

revoke all on function public.save_leads(bigint[]) from public, anon, authenticated;
grant execute on function public.save_leads(bigint[]) to authenticated;

-- ─── SlickPay invoices: one row per invoice, applied atomically ─────────────
create table if not exists public.slickpay_invoices (
  invoice_id text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  plan       text not null,
  credits    integer not null,
  applied_at timestamptz not null default now()
);
alter table public.slickpay_invoices enable row level security;

-- ─── Pending SlickPay invoices: user and plan kept at checkout time ─────────
-- The worker reads this row to apply a paid invoice even when SlickPay does
-- not echo the invoice metadata. It is cleared once the plan is applied.
create table if not exists public.slickpay_pending (
  invoice_id text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  plan       text not null,
  credits    integer not null,
  created_at timestamptz not null default now()
);
alter table public.slickpay_pending enable row level security;
grant select, insert, update, delete on public.slickpay_pending to service_role;

create or replace function public.apply_paid_invoice(
  p_invoice_id text,
  p_user_id uuid,
  p_plan text,
  p_credits integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted text;
  v_remaining integer;
begin
  if p_invoice_id is null or p_invoice_id = '' or p_user_id is null then
    raise exception 'BAD_INVOICE';
  end if;
  if p_credits is null or p_credits <= 0 then
    raise exception 'BAD_CREDITS';
  end if;

  insert into public.slickpay_invoices (invoice_id, user_id, plan, credits)
  values (p_invoice_id, p_user_id, p_plan, p_credits)
  on conflict (invoice_id) do nothing
  returning invoice_id into v_inserted;

  if v_inserted is null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  update public.profiles
     set credits_remaining = credits_remaining + p_credits,
         plan = p_plan,
         plan_status = 'active',
         trial_ends_at = now() + interval '30 days'
   where id = p_user_id
   returning credits_remaining into v_remaining;

  if v_remaining is null then
    raise exception 'USER_NOT_FOUND';
  end if;

  insert into public.credit_ledger (user_id, delta, reason, created_at)
  values (p_user_id, p_credits, p_reason, now());

  return jsonb_build_object('ok', true, 'already', false, 'credits_remaining', v_remaining);
end;
$$;

revoke all on function public.apply_paid_invoice(text, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.apply_paid_invoice(text, uuid, text, integer, text) to service_role;
