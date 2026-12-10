-- Promotion administrateur — à coller dans Supabase → SQL Editor
-- Remplace l'adresse ci-dessous si besoin, puis exécute tout le bloc.
-- Réexécutable sans risque.

-- 1. La colonne role doit exister (admin.sql l'ajoute normalement).
alter table public.profiles add column if not exists role text not null default 'user';

-- 2. Promouvoir le profil s'il existe déjà.
update public.profiles
   set role = 'admin'
 where lower(email) = lower('marysking02@gmail.com');

-- 3. Si le profil n'existe pas encore, le créer depuis le compte Auth.
insert into public.profiles (id, email, role)
select u.id, u.email, 'admin'
  from auth.users u
 where lower(u.email) = lower('marysking02@gmail.com')
   and not exists (select 1 from public.profiles p where p.id = u.id);

-- 4. Vérification : une ligne doit s'afficher avec role = admin.
select id, email, role, plan, plan_status, credits_remaining
  from public.profiles
 where lower(email) = lower('marysking02@gmail.com');
