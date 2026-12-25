-- FindThem — espace administrateur
-- À exécuter une fois dans Supabase → SQL Editor, APRÈS schema.sql.
-- Réexécutable sans risque (les policies et fonctions sont recréées).

-- ─── 1. rôle admin sur les profils ──────────────────────────────────────────
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles add column if not exists admin_note text;

create index if not exists idx_profiles_role on public.profiles(role);

-- Vrai uniquement pour un profil marqué admin. SECURITY DEFINER pour pouvoir
-- lire profiles même quand l'appelant est soumis à la RLS.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and role = 'admin'
  );
$$;

grant execute on function public.is_admin() to authenticated;

-- ─── 2. verrouillage des colonnes sensibles ─────────────────────────────────
-- Un utilisateur ne doit jamais pouvoir s'auto-promouvoir admin ni s'offrir des
-- crédits en écrivant directement dans profiles : on retire l'UPDATE global et
-- on n'autorise que les colonnes de profil. Les crédits/plans/statuts passent
-- exclusivement par les RPC SECURITY DEFINER ci-dessous (ou spend_credits).
revoke insert, update, delete on public.profiles from authenticated;

grant update (email, full_name, company, country) on public.profiles to authenticated;
grant insert (id, email, full_name, company, country, plan, plan_status, trial_ends_at, credits_remaining, created_at)
  on public.profiles to authenticated;

-- Le chemin d'insertion de secours (profil créé par l'app si le trigger n'a pas
-- tourné) ne peut pas dépasser le crédit d'essai.
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to authenticated
  with check (id = auth.uid() and credits_remaining <= 1000);

-- ─── 3. policies administrateur ─────────────────────────────────────────────
drop policy if exists profiles_select_admin on public.profiles;
create policy profiles_select_admin on public.profiles for select to authenticated
  using (public.is_admin());

drop policy if exists businesses_admin on public.businesses;
create policy businesses_admin on public.businesses for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists searches_select_admin on public.searches;
create policy searches_select_admin on public.searches for select to authenticated using (public.is_admin());
drop policy if exists searches_delete_admin on public.searches;
create policy searches_delete_admin on public.searches for delete to authenticated using (public.is_admin());

drop policy if exists search_businesses_select_admin on public.search_businesses;
create policy search_businesses_select_admin on public.search_businesses for select to authenticated using (public.is_admin());

drop policy if exists saved_leads_select_admin on public.saved_leads;
create policy saved_leads_select_admin on public.saved_leads for select to authenticated using (public.is_admin());
drop policy if exists saved_leads_delete_admin on public.saved_leads;
create policy saved_leads_delete_admin on public.saved_leads for delete to authenticated using (public.is_admin());

drop policy if exists lead_lists_select_admin on public.lead_lists;
create policy lead_lists_select_admin on public.lead_lists for select to authenticated using (public.is_admin());

drop policy if exists lead_list_items_select_admin on public.lead_list_items;
create policy lead_list_items_select_admin on public.lead_list_items for select to authenticated using (public.is_admin());

drop policy if exists lead_notes_select_admin on public.lead_notes;
create policy lead_notes_select_admin on public.lead_notes for select to authenticated using (public.is_admin());

drop policy if exists exports_select_admin on public.exports;
create policy exports_select_admin on public.exports for select to authenticated using (public.is_admin());
drop policy if exists exports_delete_admin on public.exports;
create policy exports_delete_admin on public.exports for delete to authenticated using (public.is_admin());

drop policy if exists credit_ledger_select_admin on public.credit_ledger;
create policy credit_ledger_select_admin on public.credit_ledger for select to authenticated using (public.is_admin());

-- ─── 4. RPC de gestion ──────────────────────────────────────────────────────

-- Met à jour le plan, le statut, les crédits et la note interne d'un compte.
-- Toute variation de crédits est journalisée dans credit_ledger.
create or replace function public.admin_set_user(
  target_user uuid,
  p_plan text default null,
  p_plan_status text default null,
  p_credits integer default null,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  previous integer;
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN';
  end if;

  if p_plan is not null and p_plan not in ('basic', 'starter', 'growth', 'pro') then
    raise exception 'INVALID_PLAN';
  end if;

  if p_plan_status is not null and p_plan_status not in ('trial', 'active', 'cancelled', 'suspended') then
    raise exception 'INVALID_STATUS';
  end if;

  if p_credits is not null and p_credits < 0 then
    raise exception 'INVALID_CREDITS';
  end if;

  select credits_remaining into previous from public.profiles where id = target_user;
  if previous is null then
    raise exception 'USER_NOT_FOUND';
  end if;

  update public.profiles
     set plan              = coalesce(p_plan, plan),
         plan_status       = coalesce(p_plan_status, plan_status),
         credits_remaining = coalesce(p_credits, credits_remaining),
         admin_note        = coalesce(p_admin_note, admin_note)
   where id = target_user;

  if p_credits is not null and p_credits <> previous then
    insert into public.credit_ledger (user_id, delta, reason, created_at)
    values (target_user, p_credits - previous, 'Admin adjustment', now());
  end if;
end;
$$;

grant execute on function public.admin_set_user(uuid, text, text, integer, text) to authenticated;

-- Promeut ou rétrograde un compte. Un admin ne peut pas retirer son propre rôle
-- (évite de se verrouiller dehors).
create or replace function public.admin_set_role(target_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN';
  end if;

  if target_user = auth.uid() then
    raise exception 'CANNOT_CHANGE_OWN_ROLE';
  end if;

  if p_role not in ('admin', 'user') then
    raise exception 'INVALID_ROLE';
  end if;

  update public.profiles set role = p_role where id = target_user;
  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;
end;
$$;

grant execute on function public.admin_set_role(uuid, text) to authenticated;

-- Compteurs globaux pour le tableau de bord admin (un seul aller-retour).
create or replace function public.admin_overview()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare result json;
begin
  if not public.is_admin() then
    raise exception 'NOT_ADMIN';
  end if;

  select json_build_object(
    'users',           (select count(*) from public.profiles),
    'admins',          (select count(*) from public.profiles where role = 'admin'),
    'activeUsers',     (select count(*) from public.profiles where plan_status = 'active'),
    'suspendedUsers',  (select count(*) from public.profiles where plan_status = 'suspended'),
    'newUsers7d',      (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'searches',        (select count(*) from public.searches),
    'searches7d',      (select count(*) from public.searches where created_at > now() - interval '7 days'),
    'businesses',      (select count(*) from public.businesses),
    'savedLeads',      (select count(*) from public.saved_leads),
    'exports',         (select count(*) from public.exports),
    'creditsRemaining', coalesce((select sum(credits_remaining) from public.profiles), 0),
    'creditsSpent',    coalesce((select sum(credits_spent) from public.searches), 0)
  ) into result;

  return result;
end;
$$;

grant execute on function public.admin_overview() to authenticated;

-- ─── 5. premier administrateur ──────────────────────────────────────────────
-- Remplace l'adresse ci-dessous par la tienne, puis décommente et exécute.
-- (Ou exécute-le seul après avoir créé ton compte dans l'application.)
--
-- update public.profiles set role = 'admin' where email = 'ton-adresse@exemple.com';
--
-- Vérification :
-- select id, email, role, plan, plan_status, credits_remaining from public.profiles order by created_at;
