-- AGENT FOX — Affiliate marketing : tout en un seul script.
-- Colle tout ce fichier dans Supabase → SQL Editor, puis clique Run.

-- AGENT FOX — Affiliate marketing
-- À exécuter une fois dans Supabase → SQL Editor, APRÈS schema.sql et admin.sql.
-- Puis exécuter affiliate-seed.sql (58 wilayas + communes).
-- Réexécutable sans risque (tables if not exists, policies et fonctions recréées).

create extension if not exists "pgcrypto";

-- ─── 1. catalogue produits ──────────────────────────────────────────────────
-- Prix de base = prix payé par l'affilié, marge déjà incluse. Aucune marge
-- n'est ajoutée par l'application.
create table if not exists public.affiliate_products (
  id           bigserial primary key,
  sawa9ly_id   bigint not null unique,
  name         text not null,
  description  text,
  image        text,
  images       jsonb not null default '[]'::jsonb,
  category     text,
  subcategory  text,
  base_price   numeric(12,2) not null check (base_price >= 0),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_affiliate_products_active on public.affiliate_products(is_active);
create index if not exists idx_affiliate_products_category on public.affiliate_products(category);
create index if not exists idx_affiliate_products_name on public.affiliate_products(name);

-- ─── 2. wilayas, communes, tarifs de livraison ──────────────────────────────
-- 1..69 : le découpage de 2019 compte 58 wilayas, celui de 2026 en compte 69.
-- La base accepte les deux.
create table if not exists public.wilayas (
  code    integer primary key check (code between 1 and 69),
  name    text not null,
  name_ar text
);

-- Le contrôle ci-dessus ne change pas une table déjà créée : on le recrée.
alter table public.wilayas drop constraint if exists wilayas_code_check;
alter table public.wilayas add constraint wilayas_code_check check (code between 1 and 69);

create table if not exists public.communes (
  id          bigserial primary key,
  wilaya_code integer not null references public.wilayas(code) on delete cascade,
  name        text not null,
  name_ar     text,
  unique (wilaya_code, name)
);

create index if not exists idx_communes_wilaya on public.communes(wilaya_code);

-- Un seul tarif par wilaya et par type. Prix vide (null) = livraison
-- indisponible pour ce type dans cette wilaya.
create table if not exists public.delivery_rates (
  wilaya_code integer primary key references public.wilayas(code) on delete cascade,
  price_office numeric(10,2) check (price_office is null or price_office >= 0),
  price_home   numeric(10,2) check (price_home is null or price_home >= 0),
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users(id) on delete set null
);

-- ─── 3. commandes ───────────────────────────────────────────────────────────
create sequence if not exists public.affiliate_order_seq;

create table if not exists public.affiliate_orders (
  id                bigserial primary key,
  order_number      text not null unique
                    default ('AF-' || to_char(now(), 'YYMMDD') || '-' ||
                             lpad(nextval('public.affiliate_order_seq')::text, 4, '0')),
  affiliate_id      uuid not null references auth.users(id) on delete cascade,
  product_id        bigint references public.affiliate_products(id) on delete set null,
  product_name      text not null,
  quantity          integer not null check (quantity between 1 and 999),
  base_price        numeric(12,2) not null check (base_price >= 0),
  sell_price        numeric(12,2) not null check (sell_price >= 0),
  delivery_type     text not null check (delivery_type in ('office', 'home')),
  delivery_fee      numeric(10,2) not null default 0 check (delivery_fee >= 0),
  total             numeric(12,2) not null check (total >= 0),
  commission        numeric(12,2) not null check (commission >= 0),
  customer_name     text not null,
  customer_phone    text not null,
  wilaya_code       integer not null references public.wilayas(code),
  commune_id        bigint references public.communes(id),
  address           text,
  note              text,
  status            text not null default 'new'
                    check (status in ('new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned')),
  -- 1. "Commande" affichage : la commission suit le statut, sans mise à jour
  -- manuelle possible (donc jamais désynchronisée).
  commission_status text generated always as (
                      case
                        when status = 'delivered' then 'approved'
                        when status in ('cancelled', 'returned') then 'cancelled'
                        else 'pending'
                      end
                    ) stored,
  idempotency_key   text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (affiliate_id, idempotency_key)
);

create index if not exists idx_affiliate_orders_affiliate on public.affiliate_orders(affiliate_id, created_at desc);
create index if not exists idx_affiliate_orders_status on public.affiliate_orders(status);
create index if not exists idx_affiliate_orders_wilaya on public.affiliate_orders(wilaya_code);
create index if not exists idx_affiliate_orders_phone on public.affiliate_orders(customer_phone);

create table if not exists public.affiliate_order_events (
  id         bigserial primary key,
  order_id   bigint not null references public.affiliate_orders(id) on delete cascade,
  status     text not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  note       text
);

create index if not exists idx_affiliate_order_events_order on public.affiliate_order_events(order_id, changed_at);

-- ─── 4. utilitaires ─────────────────────────────────────────────────────────

-- Numéro algérien : 0(5|6|7) + 8 chiffres, ou +213/00213 suivi du même numéro.
-- Renvoie la forme 0XXXXXXXXX, ou null si le numéro est invalide.
create or replace function public.affiliate_norm_phone(p text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare v text;
begin
  if p is null then return null; end if;
  v := regexp_replace(p, '[^0-9+]', '', 'g');
  if v ~ '^0[567][0-9]{8}$' then return v; end if;
  if v ~ '^\+213[567][0-9]{8}$' then return '0' || substr(v, 5); end if;
  if v ~ '^00213[567][0-9]{8}$' then return '0' || substr(v, 6); end if;
  return null;
end;
$$;

-- Le canal de la commande doit rester cohérent même si un admin réécrit une
-- ligne à la main : updated_at suit toute modification.
create or replace function public.affiliate_orders_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists affiliate_orders_touch on public.affiliate_orders;
create trigger affiliate_orders_touch
  before update on public.affiliate_orders
  for each row execute function public.affiliate_orders_touch();

-- ─── 5. privilèges ──────────────────────────────────────────────────────────
grant select on public.affiliate_products, public.wilayas, public.communes,
  public.delivery_rates, public.affiliate_orders, public.affiliate_order_events
  to authenticated;

-- Écritures : la RLS ci-dessous réserve ces tables à l'admin (les fonctions
-- SECURITY DEFINER contournent la RLS pour les affiliés).
grant insert, update, delete on public.affiliate_products, public.delivery_rates to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ─── 6. row level security ──────────────────────────────────────────────────
alter table public.affiliate_products     enable row level security;
alter table public.wilayas                enable row level security;
alter table public.communes               enable row level security;
alter table public.delivery_rates         enable row level security;
alter table public.affiliate_orders       enable row level security;
alter table public.affiliate_order_events enable row level security;

-- Produits : un affilié ne voit que les produits actifs. L'admin voit tout.
drop policy if exists affiliate_products_read on public.affiliate_products;
create policy affiliate_products_read on public.affiliate_products for select to authenticated
  using (is_active or public.is_admin());

drop policy if exists affiliate_products_admin on public.affiliate_products;
create policy affiliate_products_admin on public.affiliate_products for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Référentiel : lecture pour tous les comptes connectés, écriture admin seule.
drop policy if exists wilayas_read on public.wilayas;
create policy wilayas_read on public.wilayas for select to authenticated using (true);
drop policy if exists wilayas_admin on public.wilayas;
create policy wilayas_admin on public.wilayas for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists communes_read on public.communes;
create policy communes_read on public.communes for select to authenticated using (true);
drop policy if exists communes_admin on public.communes;
create policy communes_admin on public.communes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists delivery_rates_read on public.delivery_rates;
create policy delivery_rates_read on public.delivery_rates for select to authenticated using (true);
drop policy if exists delivery_rates_admin on public.delivery_rates;
create policy delivery_rates_admin on public.delivery_rates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Commandes : un affilié ne lit que les siennes ; l'admin lit tout.
-- Aucune policy d'écriture pour l'affilié : la création et l'annulation
-- passent uniquement par les fonctions ci-dessous, qui recalculent tout.
drop policy if exists affiliate_orders_read on public.affiliate_orders;
create policy affiliate_orders_read on public.affiliate_orders for select to authenticated
  using (affiliate_id = auth.uid() or public.is_admin());

-- Aucune policy d'UPDATE : même l'admin change un statut via
-- affiliate_set_order_status(), sinon l'historique ne serait pas écrit.

drop policy if exists affiliate_order_events_read on public.affiliate_order_events;
create policy affiliate_order_events_read on public.affiliate_order_events for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.affiliate_orders o
       where o.id = order_id and o.affiliate_id = auth.uid()
    )
  );

-- ─── 7. création d'une commande (recalcul serveur) ─────────────────────────
-- Tous les montants sont relus en base : prix de base, tarif de livraison.
-- Le prix envoyé par le navigateur n'est accepté que s'il est >= prix de base.
create or replace function public.affiliate_create_order(
  p_product_id    bigint,
  p_quantity      integer,
  p_sell_price    numeric,
  p_customer_name text,
  p_customer_phone text,
  p_wilaya_code   integer,
  p_commune_id    bigint,
  p_delivery_type text,
  p_address       text default null,
  p_note          text default null,
  p_idempotency   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user     uuid := auth.uid();
  v_product  public.affiliate_products;
  v_rate     public.delivery_rates;
  v_order    public.affiliate_orders;
  v_phone    text;
  v_name     text;
  v_address  text;
  v_note     text;
  v_qty      integer := coalesce(p_quantity, 0);
  v_sell     numeric;
  v_fee      numeric;
  v_key      text := nullif(btrim(coalesce(p_idempotency, '')), '');
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;

  if v_qty < 1 or v_qty > 999 then raise exception 'INVALID_QUANTITY'; end if;

  v_name := left(btrim(coalesce(p_customer_name, '')), 120);
  if v_name = '' then raise exception 'CUSTOMER_NAME_REQUIRED'; end if;

  v_phone := public.affiliate_norm_phone(p_customer_phone);
  if v_phone is null then raise exception 'INVALID_PHONE'; end if;

  v_address := nullif(btrim(coalesce(p_address, '')), '');
  v_address := left(v_address, 400);
  v_note := nullif(left(btrim(coalesce(p_note, '')), 1000), '');

  if p_delivery_type is null or p_delivery_type not in ('office', 'home') then
    raise exception 'INVALID_DELIVERY_TYPE';
  end if;
  if p_delivery_type = 'home' and v_address is null then
    raise exception 'ADDRESS_REQUIRED';
  end if;

  -- Anti-doublon : le même envoi (double clic, réseau qui rejoue) renvoie la
  -- commande déjà créée au lieu d'en créer une seconde.
  if v_key is not null then
    select * into v_order from public.affiliate_orders
     where affiliate_id = v_user and idempotency_key = v_key;
    if found then return to_jsonb(v_order); end if;
  end if;

  -- Quota: limit orders per affiliate in a 24h window.
  if (select count(*) from public.affiliate_orders
       where affiliate_id = v_user and created_at > now() - interval '24 hours') >= 50 then
    raise exception 'ORDER_QUOTA_EXCEEDED';
  end if;

  select * into v_product from public.affiliate_products where id = p_product_id;
  if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
  if not v_product.is_active then raise exception 'PRODUCT_INACTIVE'; end if;

  if p_sell_price is null or p_sell_price < v_product.base_price then
    raise exception 'SELL_PRICE_TOO_LOW';
  end if;
  v_sell := round(p_sell_price, 2);

  if p_wilaya_code is null or not exists (select 1 from public.wilayas where code = p_wilaya_code) then
    raise exception 'INVALID_WILAYA';
  end if;
  if p_commune_id is not null and not exists (
    select 1 from public.communes where id = p_commune_id and wilaya_code = p_wilaya_code
  ) then
    raise exception 'INVALID_COMMUNE';
  end if;

  select * into v_rate from public.delivery_rates where wilaya_code = p_wilaya_code;
  if found then
    v_fee := case when p_delivery_type = 'office' then v_rate.price_office else v_rate.price_home end;
  end if;
  if v_fee is null then raise exception 'DELIVERY_UNAVAILABLE'; end if;

  insert into public.affiliate_orders (
    affiliate_id, product_id, product_name, quantity, base_price, sell_price,
    delivery_type, delivery_fee, total, commission,
    customer_name, customer_phone, wilaya_code, commune_id, address, note,
    status, idempotency_key
  ) values (
    v_user, v_product.id, v_product.name, v_qty, v_product.base_price, v_sell,
    p_delivery_type, v_fee,
    round(v_sell * v_qty + v_fee, 2),
    round((v_sell - v_product.base_price) * v_qty, 2),
    v_name, v_phone, p_wilaya_code, p_commune_id, v_address, v_note,
    'new', v_key
  )
  on conflict (affiliate_id, idempotency_key) do nothing
  returning * into v_order;

  if v_order.id is null then
    select * into v_order from public.affiliate_orders
     where affiliate_id = v_user and idempotency_key = v_key;
    return to_jsonb(v_order);
  end if;

  insert into public.affiliate_order_events (order_id, status, changed_by, note)
  values (v_order.id, 'new', v_user, 'Créée');

  return to_jsonb(v_order);
end;
$$;

grant execute on function public.affiliate_create_order(bigint, integer, numeric, text, text, integer, bigint, text, text, text, text)
  to authenticated;

-- ─── 8. annulation par l'affilié (seulement une commande « nouvelle ») ─────
create or replace function public.affiliate_cancel_order(p_order_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_order public.affiliate_orders;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;

  select * into v_order from public.affiliate_orders
   where id = p_order_id and affiliate_id = v_user
   for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status <> 'new' then raise exception 'ORDER_NOT_CANCELLABLE'; end if;

  update public.affiliate_orders
     set status = 'cancelled'
   where id = v_order.id
   returning * into v_order;

  insert into public.affiliate_order_events (order_id, status, changed_by, note)
  values (v_order.id, 'cancelled', v_user, 'Annulée par l''affilié');

  return to_jsonb(v_order);
end;
$$;

grant execute on function public.affiliate_cancel_order(bigint) to authenticated;

-- ─── 9. changement de statut (admin) ───────────────────────────────────────
create or replace function public.affiliate_set_order_status(
  p_order_id bigint,
  p_status   text,
  p_note     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.affiliate_orders;
  v_note  text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  if p_status is null or p_status not in ('new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned') then
    raise exception 'INVALID_STATUS';
  end if;

  select * into v_order from public.affiliate_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status = p_status then return to_jsonb(v_order); end if;

  -- Enforce a valid status transition.
  if not (
    (v_order.status = 'new' and p_status in ('confirmed', 'cancelled')) or
    (v_order.status = 'confirmed' and p_status in ('shipped', 'cancelled')) or
    (v_order.status = 'shipped' and p_status in ('delivered', 'returned')) or
    (v_order.status = 'delivered' and p_status = 'returned')
  ) then
    raise exception 'INVALID_STATUS_TRANSITION';
  end if;

  update public.affiliate_orders
     set status = p_status
   where id = v_order.id
   returning * into v_order;

  insert into public.affiliate_order_events (order_id, status, changed_by, note)
  values (v_order.id, p_status, auth.uid(), v_note);

  return to_jsonb(v_order);
end;
$$;

grant execute on function public.affiliate_set_order_status(bigint, text, text) to authenticated;

-- ─── 10. tarifs de livraison (admin, enregistrement groupé) ────────────────
-- p_rows = [{"wilaya_code": 1, "price_office": 600, "price_home": 900}, ...]
-- Un prix null enregistre « indisponible » pour ce type.
create or replace function public.affiliate_set_delivery_rates(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row  jsonb;
  v_code integer;
  v_office numeric;
  v_home   numeric;
  v_count  integer := 0;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'INVALID_ROWS'; end if;
  if jsonb_array_length(p_rows) > 200 then raise exception 'TOO_MANY_ROWS'; end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_code := nullif(v_row->>'wilaya_code', '')::integer;
    v_office := nullif(v_row->>'price_office', '')::numeric;
    v_home := nullif(v_row->>'price_home', '')::numeric;

    if v_code is null or v_code < 1 or v_code > 69 then raise exception 'INVALID_WILAYA'; end if;
    if (v_office is not null and (v_office < 0 or v_office > 100000))
       or (v_home is not null and (v_home < 0 or v_home > 100000)) then
      raise exception 'INVALID_PRICE';
    end if;

    insert into public.delivery_rates (wilaya_code, price_office, price_home, updated_at, updated_by)
    values (v_code, v_office, v_home, now(), auth.uid())
    on conflict (wilaya_code) do update
      set price_office = excluded.price_office,
          price_home   = excluded.price_home,
          updated_at   = now(),
          updated_by   = auth.uid();
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

grant execute on function public.affiliate_set_delivery_rates(jsonb) to authenticated;

-- ─── 11. import du catalogue (admin, par lots) ─────────────────────────────
-- p_rows = [{sawa9ly_id, name, description, image, images, category,
--            subcategory, base_price, is_active}, ...]
-- Upsert sur sawa9ly_id : jamais de doublon, un produit absent du fichier
-- n'est jamais supprimé.
create or replace function public.affiliate_import_products(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row      jsonb;
  v_id       bigint;
  v_name     text;
  v_price    numeric;
  v_images   jsonb;
  v_image    text;
  v_existed  boolean;
  v_created  integer := 0;
  v_updated  integer := 0;
  v_skipped  jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'INVALID_ROWS'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'TOO_MANY_ROWS'; end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_id := nullif(v_row->>'sawa9ly_id', '')::bigint;
    v_name := left(btrim(coalesce(v_row->>'name', '')), 300);
    v_price := nullif(v_row->>'base_price', '')::numeric;

    if v_id is null or v_name = '' or v_price is null or v_price < 0 then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object(
        'sawa9ly_id', v_row->>'sawa9ly_id',
        'name', v_row->>'name',
        'reason', case
          when v_id is null then 'sawa9ly_id invalide'
          when v_name = '' then 'nom vide'
          when v_price is null then 'prix absent ou non numérique'
          else 'prix négatif' end
      ));
      continue;
    end if;

    v_images := case when jsonb_typeof(v_row->'images') = 'array' then v_row->'images' else '[]'::jsonb end;
    v_image := nullif(btrim(coalesce(v_row->>'image', '')), '');
    if v_image is null and v_images <> '[]'::jsonb then v_image := v_images->>0; end if;

    select exists (select 1 from public.affiliate_products where sawa9ly_id = v_id) into v_existed;

    insert into public.affiliate_products (
      sawa9ly_id, name, description, image, images, category, subcategory, base_price, is_active, updated_at
    ) values (
      v_id,
      v_name,
      nullif(btrim(coalesce(v_row->>'description', '')), ''),
      v_image,
      v_images,
      nullif(left(btrim(coalesce(v_row->>'category', '')), 120), ''),
      nullif(left(btrim(coalesce(v_row->>'subcategory', '')), 120), ''),
      round(v_price, 2),
      coalesce((v_row->>'is_active')::boolean, true),
      now()
    )
    on conflict (sawa9ly_id) do update
      set name        = excluded.name,
          description = excluded.description,
          image       = excluded.image,
          images      = excluded.images,
          category    = excluded.category,
          subcategory = excluded.subcategory,
          base_price  = excluded.base_price,
          is_active   = excluded.is_active,
          updated_at  = now();

    if v_existed then v_updated := v_updated + 1; else v_created := v_created + 1; end if;
  end loop;

  return jsonb_build_object('created', v_created, 'updated', v_updated, 'skipped', v_skipped);
end;
$$;

grant execute on function public.affiliate_import_products(jsonb) to authenticated;

-- ─── 12. activer / désactiver en masse (admin) ─────────────────────────────
create or replace function public.affiliate_set_products_active(p_ids bigint[], p_active boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_count integer;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  if p_ids is null or array_length(p_ids, 1) is null then raise exception 'NOTHING_SELECTED'; end if;
  if array_length(p_ids, 1) > 1000 then raise exception 'TOO_MANY_ROWS'; end if;

  update public.affiliate_products
     set is_active = coalesce(p_active, true), updated_at = now()
   where id = any(p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.affiliate_set_products_active(bigint[], boolean) to authenticated;

-- ─── 13. récapitulatif par affilié (admin) ─────────────────────────────────
create or replace function public.affiliate_sales_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into result
  from (
    select o.affiliate_id,
           p.email,
           p.full_name,
           count(*)::int                                              as orders_count,
           count(*) filter (where o.commission_status = 'pending')::int   as pending_count,
           count(*) filter (where o.commission_status = 'approved')::int  as approved_count,
           count(*) filter (where o.commission_status = 'cancelled')::int as cancelled_count,
           coalesce(sum(o.commission) filter (where o.commission_status = 'pending'), 0)  as pending_amount,
           coalesce(sum(o.commission) filter (where o.commission_status = 'approved'), 0) as approved_amount
      from public.affiliate_orders o
      left join public.profiles p on p.id = o.affiliate_id
     group by o.affiliate_id, p.email, p.full_name
     order by 6 desc
  ) t;

  return result;
end;
$$;

grant execute on function public.affiliate_sales_summary() to authenticated;

-- Vérification après exécution :
-- select count(*) from public.wilayas;   -- doit valoir 58
-- select count(*) from public.communes;  -- doit valoir 1541

-- ─── données : wilayas et communes ───────────────────────────────────

-- Algeria: 58 wilayas and their communes.
-- Generated by scripts/build-affiliate-seed.mjs — run AFTER affiliate.sql.
-- Source: github.com/wadiemendja/algeria-communes-wilayas (MIT).

insert into public.wilayas (code, name, name_ar) values
  (1, 'Adrar', 'أدرار'),
  (2, 'Chlef', 'الشلف'),
  (3, 'Laghouat', 'الأغواط'),
  (4, 'Oum El Bouaghi', 'أم البواقي'),
  (5, 'Batna', 'باتنة'),
  (6, 'Béjaïa', 'بجاية'),
  (7, 'Biskra', 'بسكرة'),
  (8, 'Béchar', 'بشار'),
  (9, 'Blida', 'البليدة'),
  (10, 'Bouira', 'البويرة'),
  (11, 'Tamanrasset', 'تمنراست'),
  (12, 'Tébessa', 'تبسة'),
  (13, 'Tlemcen', 'تلمسان'),
  (14, 'Tiaret', 'تيارت'),
  (15, 'Tizi Ouzou', 'تيزي وزو'),
  (16, 'Alger', 'الجزائر'),
  (17, 'Djelfa', 'الجلفة'),
  (18, 'Jijel', 'جيجل'),
  (19, 'Sétif', 'سطيف'),
  (20, 'Saïda', 'سعيدة'),
  (21, 'Skikda', 'سكيكدة'),
  (22, 'Sidi Bel Abbès', 'سيدي بلعباس'),
  (23, 'Annaba', 'عنابة'),
  (24, 'Guelma', 'قالمة'),
  (25, 'Constantine', 'قسنطينة'),
  (26, 'Médéa', 'المدية'),
  (27, 'Mostaganem', 'مستغانم'),
  (28, 'M''Sila', 'المسيلة'),
  (29, 'Mascara', 'معسكر'),
  (30, 'Ouargla', 'ورقلة'),
  (31, 'Oran', 'وهران'),
  (32, 'El Bayadh', 'البيض'),
  (33, 'Illizi', 'إليزي'),
  (34, 'Bordj Bou Arreridj', 'برج بوعريريج'),
  (35, 'Boumerdès', 'بومرداس'),
  (36, 'El Tarf', 'الطارف'),
  (37, 'Tindouf', 'تندوف'),
  (38, 'Tissemsilt', 'تيسمسيلت'),
  (39, 'El Oued', 'الوادي'),
  (40, 'Khenchela', 'خنشلة'),
  (41, 'Souk Ahras', 'سوق أهراس'),
  (42, 'Tipaza', 'تيبازة'),
  (43, 'Mila', 'ميلة'),
  (44, 'Aïn Defla', 'عين الدفلة'),
  (45, 'Naâma', 'النعامة'),
  (46, 'Aïn Témouchent', 'عين تيموشنت'),
  (47, 'Ghardaïa', 'غرداية'),
  (48, 'Relizane', 'غليزان'),
  (49, 'Timimoun', 'تيميمون'),
  (50, 'Bordj Badji Mokhtar', 'برج باجي مختار'),
  (51, 'Ouled Djellal', 'أولاد جلال'),
  (52, 'Béni Abbès', 'بني عباس'),
  (53, 'In Salah', 'عين صالح'),
  (54, 'In Guezzam', 'عين قزام'),
  (55, 'Touggourt', 'تقرت'),
  (56, 'Djanet', 'جانت'),
  (57, 'El Meghaier', 'المغير'),
  (58, 'El Menia', 'المنيعة')
on conflict (code) do update set name = excluded.name, name_ar = excluded.name_ar;

-- Communes are matched on (wilaya_code, name) so re-running never duplicates.
insert into public.communes (wilaya_code, name, name_ar) values
  (1, 'Adrar', 'أدرار'),
  (1, 'Akabli', 'اقبلي'),
  (1, 'Aoulef', 'أولف'),
  (1, 'Bouda', 'بودة'),
  (1, 'Fenoughil', 'فنوغيل'),
  (1, 'In Zghmir', 'إن زغمير'),
  (1, 'Ouled Ahmed Timmi', 'أولاد أحمد تيمي'),
  (1, 'Reggane', 'رقان'),
  (1, 'Sali', 'سالي'),
  (1, 'Sebaa', 'السبع'),
  (1, 'Tamantit', 'تامنطيط'),
  (1, 'Tamest', 'تامست'),
  (1, 'Timekten', 'تيمقتن'),
  (1, 'Tit', 'تيت'),
  (1, 'Tsabit', 'تسابيت'),
  (1, 'Zaouiet Kounta', 'زاوية كنتة'),
  (2, 'Abou El Hassane', 'أبو الحسن'),
  (2, 'Ain Merane', 'عين مران'),
  (2, 'Benairia', 'بنايرية'),
  (2, 'Beni  Bouattab', 'بني بوعتاب'),
  (2, 'Beni Haoua', 'بني حواء'),
  (2, 'Beni Rached', 'بني راشد'),
  (2, 'Boukadir', 'بوقادير'),
  (2, 'Bouzeghaia', 'بوزغاية'),
  (2, 'Breira', 'بريرة'),
  (2, 'Chettia', 'الشطية'),
  (2, 'Chlef', 'الشلف'),
  (2, 'Dahra', 'الظهرة'),
  (2, 'El Hadjadj', 'الحجاج'),
  (2, 'El Karimia', 'الكريمية'),
  (2, 'El Marsa', 'المرسى'),
  (2, 'Harchoun', 'حرشون'),
  (2, 'Herenfa', 'الهرانفة'),
  (2, 'Labiod Medjadja', 'الأبيض مجاجة'),
  (2, 'Moussadek', 'مصدق'),
  (2, 'Oued Fodda', 'وادي الفضة'),
  (2, 'Oued Goussine', 'وادي قوسين'),
  (2, 'Oued Sly', 'وادي سلي'),
  (2, 'Ouled Abbes', 'أولاد عباس'),
  (2, 'Ouled Ben Abdelkader', 'أولاد بن عبد القادر'),
  (2, 'Ouled Fares', 'أولاد فارس'),
  (2, 'Oum Drou', 'أم الدروع'),
  (2, 'Sendjas', 'سنجاس'),
  (2, 'Sidi Abderrahmane', 'سيدي عبد الرحمن'),
  (2, 'Sidi Akkacha', 'سيدي عكاشة'),
  (2, 'Sobha', 'الصبحة'),
  (2, 'Tadjena', 'تاجنة'),
  (2, 'Talassa', 'تلعصة'),
  (2, 'Taougrit', 'تاوقريت'),
  (2, 'Tenes', 'تنس'),
  (2, 'Zeboudja', 'الزبوجة'),
  (3, 'Aflou', 'أفلو'),
  (3, 'Ain Madhi', 'عين ماضي'),
  (3, 'Ain Sidi Ali', 'عين سيدي علي'),
  (3, 'Benacer Benchohra', 'بن ناصر بن شهرة'),
  (3, 'Brida', 'بريدة'),
  (3, 'El Assafia', 'العسافية'),
  (3, 'El Beidha', 'البيضاء'),
  (3, 'El Ghicha', 'الغيشة'),
  (3, 'El Haouaita', 'الحويطة'),
  (3, 'Gueltat Sidi Saad', 'قلتة سيدي سعد'),
  (3, 'Hadj Mechri', 'الحاج مشري'),
  (3, 'Hassi Delaa', 'حاسي الدلاعة'),
  (3, 'Hassi R''mel', 'حاسي الرمل'),
  (3, 'Kheneg', 'الخنق'),
  (3, 'Ksar El Hirane', 'قصر الحيران'),
  (3, 'Laghouat', 'الأغواط'),
  (3, 'Oued M''zi', 'وادي مزي'),
  (3, 'Oued Morra', 'وادي مرة'),
  (3, 'Sebgag', 'سبقاق'),
  (3, 'Sidi Bouzid', 'سيدي بوزيد'),
  (3, 'Sidi Makhlouf', 'سيدي مخلوف'),
  (3, 'Tadjemout', 'تاجموت'),
  (3, 'Tadjrouna', 'تاجرونة'),
  (3, 'Taouiala', 'تاويالة'),
  (4, 'Ain Babouche', 'عين ببوش'),
  (4, 'Ain Beida', 'عين البيضاء'),
  (4, 'Ain Diss', 'عين الديس'),
  (4, 'Ain Fekroun', 'عين فكرون'),
  (4, 'Ain Kercha', 'عين كرشة'),
  (4, 'Ain M''lila', 'عين مليلة'),
  (4, 'Ain Zitoun', 'عين الزيتون'),
  (4, 'Behir Chergui', 'بحير الشرقي'),
  (4, 'Berriche', 'بريش'),
  (4, 'Bir Chouhada', 'بئر الشهداء'),
  (4, 'Dhalaa', 'الضلعة'),
  (4, 'El Amiria', 'العامرية'),
  (4, 'El Belala', 'البلالة'),
  (4, 'El Djazia', 'الجازية'),
  (4, 'El Fedjoudj Boughrara Sa', 'الفجوج بوغرارة سعودي'),
  (4, 'El Harmilia', 'الحرملية'),
  (4, 'Fkirina', 'فكيرينة'),
  (4, 'Hanchir Toumghani', 'هنشير تومغني'),
  (4, 'Ksar Sbahi', 'قصر الصباحي'),
  (4, 'Meskiana', 'مسكيانة'),
  (4, 'Oued Nini', 'وادي نيني'),
  (4, 'Ouled Gacem', 'أولاد قاسم'),
  (4, 'Ouled Hamla', 'أولاد حملة'),
  (4, 'Ouled Zouai', 'أولاد زواي'),
  (4, 'Oum El Bouaghi', 'أم البواقي'),
  (4, 'Rahia', 'الرحية'),
  (4, 'Sigus', 'سيقوس'),
  (4, 'Souk Naamane', 'سوق نعمان'),
  (4, 'Zorg', 'الزرق'),
  (5, 'Ain Djasser', 'عين جاسر'),
  (5, 'Ain Touta', 'عين التوتة'),
  (5, 'Ain Yagout', 'عين ياقوت'),
  (5, 'Arris', 'أريس'),
  (5, 'Azil Abedelkader', 'عزيل عبد القادر'),
  (5, 'Barika', 'بريكة'),
  (5, 'Batna', 'باتنة'),
  (5, 'Beni Foudhala El Hakania', 'بني فضالة الحقانية'),
  (5, 'Bitam', 'بيطام'),
  (5, 'Boulhilat', 'بولهيلات'),
  (5, 'Boumagueur', 'بومقر'),
  (5, 'Boumia', 'بومية'),
  (5, 'Bouzina', 'بوزينة'),
  (5, 'Chemora', 'الشمرة'),
  (5, 'Chir', 'شير'),
  (5, 'Djerma', 'جرمة'),
  (5, 'Djezzar', 'الجزار'),
  (5, 'El Hassi', 'الحاسي'),
  (5, 'El Madher', 'المعذر'),
  (5, 'Fesdis', 'فسديس'),
  (5, 'Foum Toub', 'فم الطوب'),
  (5, 'Ghassira', 'غسيرة'),
  (5, 'Gosbat', 'القصبات'),
  (5, 'Guigba', 'القيقبة'),
  (5, 'Hidoussa', 'حيدوسة'),
  (5, 'Ichemoul', 'إشمول'),
  (5, 'Inoughissen', 'إينوغيسن'),
  (5, 'Kimmel', 'كيمل'),
  (5, 'Ksar Bellezma', 'قصر بلزمة'),
  (5, 'Larbaa', 'لارباع'),
  (5, 'Lazrou', 'لازرو'),
  (5, 'Lemcene', 'لمسان'),
  (5, 'M Doukal', 'إمدوكل'),
  (5, 'Maafa', 'معافة'),
  (5, 'Menaa', 'منعة'),
  (5, 'Merouana', 'مروانة'),
  (5, 'N Gaous', 'نقاوس'),
  (5, 'Oued Chaaba', 'وادي الشعبة'),
  (5, 'Oued El Ma', 'وادي الماء'),
  (5, 'Oued Taga', 'وادي الطاقة'),
  (5, 'Ouled Ammar', 'أولاد عمار'),
  (5, 'Ouled Aouf', 'أولاد عوف'),
  (5, 'Ouled Fadel', 'أولاد فاضل'),
  (5, 'Ouled Sellem', 'أولاد سلام'),
  (5, 'Ouled Si Slimane', 'أولاد سي سليمان'),
  (5, 'Ouyoun El Assafir', 'عيون العصافير'),
  (5, 'Rahbat', 'الرحبات'),
  (5, 'Ras El Aioun', 'رأس العيون'),
  (5, 'Sefiane', 'سفيان'),
  (5, 'Seggana', 'سقانة'),
  (5, 'Seriana', 'سريانة'),
  (5, 'T Kout', 'تكوت'),
  (5, 'Talkhamt', 'تالخمت'),
  (5, 'Taxlent', 'تاكسلانت'),
  (5, 'Tazoult', 'تازولت'),
  (5, 'Teniet El Abed', 'ثنية العابد'),
  (5, 'Tighanimine', 'تيغانمين'),
  (5, 'Tigharghar', 'تغرغار'),
  (5, 'Tilatou', 'تيلاطو'),
  (5, 'Timgad', 'تيمقاد'),
  (5, 'Zanet El Beida', 'زانة البيضاء'),
  (6, 'Adekar', 'أدكار'),
  (6, 'Ait R''zine', 'أيت رزين'),
  (6, 'Ait-Smail', 'أيت إسماعيل'),
  (6, 'Akbou', 'أقبو'),
  (6, 'Akfadou', 'أكفادو'),
  (6, 'Amalou', 'أمالو'),
  (6, 'Amizour', 'أميزور'),
  (6, 'Aokas', 'أوقاس'),
  (6, 'Barbacha', 'برباشة'),
  (6, 'Bejaia', 'بجاية'),
  (6, 'Beni Djellil', 'بني جليل'),
  (6, 'Beni K''sila', 'بني كسيلة'),
  (6, 'Beni-Mallikeche', 'بني مليكش'),
  (6, 'Benimaouche', 'بني معوش'),
  (6, 'Boudjellil', 'بو جليل'),
  (6, 'Bouhamza', 'بوحمزة'),
  (6, 'Boukhelifa', 'بوخليفة'),
  (6, 'Chellata', 'شلاطة'),
  (6, 'Chemini', 'شميني'),
  (6, 'Darguina', 'درقينة'),
  (6, 'Dra El Caid', 'ذراع القايد'),
  (6, 'El Kseur', 'القصر'),
  (6, 'Fenaia Il Maten', 'فناية الماثن'),
  (6, 'Feraoun', 'فرعون'),
  (6, 'Ighil-Ali', 'إغيل علي'),
  (6, 'Ighram', 'اغرم'),
  (6, 'Kendira', 'كنديرة'),
  (6, 'Kherrata', 'خراطة'),
  (6, 'Leflaye', 'الفلاي'),
  (6, 'M''cisna', 'مسيسنة'),
  (6, 'Melbou', 'مالبو'),
  (6, 'Oued Ghir', 'وادي غير'),
  (6, 'Ouzellaguen', 'أوزلاقن'),
  (6, 'Seddouk', 'صدوق'),
  (6, 'Sidi Ayad', 'سيدي عياد'),
  (6, 'Sidi-Aich', 'سيدي عيش'),
  (6, 'Smaoun', 'سمعون'),
  (6, 'Souk El Tenine', 'سوق لإثنين'),
  (6, 'Souk Oufella', 'سوق اوفلا'),
  (6, 'Tala Hamza', 'تالة حمزة'),
  (6, 'Tamokra', 'تامقرة'),
  (6, 'Tamridjet', 'تامريجت'),
  (6, 'Taourit Ighil', 'تاوريرت إغيل'),
  (6, 'Taskriout', 'تاسكريوت'),
  (6, 'Tazmalt', 'تازمالت'),
  (6, 'Tibane', 'طيبان'),
  (6, 'Tichy', 'تيشي'),
  (6, 'Tifra', 'تيفرة'),
  (6, 'Timezrit', 'تيمزريت'),
  (6, 'Tinebdar', 'تينبدار'),
  (6, 'Tizi-N''berber', 'تيزي نبربر'),
  (6, 'Toudja', 'توجة'),
  (7, 'Ain Naga', 'عين الناقة'),
  (7, 'Ain Zaatout', 'عين زعطوط'),
  (7, 'Biskra', 'بسكرة'),
  (7, 'Bordj Ben Azzouz', 'برج بن عزوز'),
  (7, 'Bouchakroun', 'بوشقرون'),
  (7, 'Branis', 'برانيس'),
  (7, 'Chetma', 'شتمة'),
  (7, 'Djemorah', 'جمورة'),
  (7, 'El Feidh', 'الفيض'),
  (7, 'El Ghrous', 'الغروس'),
  (7, 'El Hadjab', 'الحاجب'),
  (7, 'El Haouch', 'الحوش'),
  (7, 'El Kantara', 'القنطرة'),
  (7, 'El Outaya', 'الوطاية'),
  (7, 'Foughala', 'فوغالة'),
  (7, 'Khenguet Sidi Nadji', 'خنقة سيدي ناجي'),
  (7, 'Lichana', 'ليشانة'),
  (7, 'Lioua', 'ليوة'),
  (7, 'M''chouneche', 'مشونش'),
  (7, 'M''lili', 'مليلي'),
  (7, 'Mekhadma', 'مخادمة'),
  (7, 'Meziraa', 'المزيرعة'),
  (7, 'Oumache', 'أوماش'),
  (7, 'Ourlal', 'أورلال'),
  (7, 'Sidi Okba', 'سيدي عقبة'),
  (7, 'Tolga', 'طولقة'),
  (7, 'Zeribet El Oued', 'زريبة الوادي'),
  (8, 'Abadla', 'العبادلة'),
  (8, 'Bechar', 'بشار'),
  (8, 'Beni-Ounif', 'بني ونيف'),
  (8, 'Boukais', 'بوكايس'),
  (8, 'Erg-Ferradj', 'عرق فراج'),
  (8, 'Kenadsa', 'القنادسة'),
  (8, 'Lahmar', 'لحمر'),
  (8, 'Machraa-Houari-Boumediene', 'مشرع هواري بومدين'),
  (8, 'Meridja', 'المريجة'),
  (8, 'Mogheul', 'موغل'),
  (8, 'Taghit', 'تاغيت'),
  (9, 'Ain Romana', 'عين الرمانة'),
  (9, 'Beni Mered', 'بني مراد'),
  (9, 'Beni-Tamou', 'بني تامو'),
  (9, 'Benkhelil', 'بن خليل'),
  (9, 'Blida', 'البليدة'),
  (9, 'Bouarfa', 'بوعرفة'),
  (9, 'Boufarik', 'بوفاريك'),
  (9, 'Bougara', 'بوقرة'),
  (9, 'Bouinan', 'بوعينان'),
  (9, 'Chebli', 'الشبلي'),
  (9, 'Chiffa', 'الشفة'),
  (9, 'Chrea', 'الشريعة'),
  (9, 'Djebabra', 'جبابرة'),
  (9, 'El-Affroun', 'العفرون'),
  (9, 'Guerrouaou', 'قرواو'),
  (9, 'Hammam Elouane', 'حمام ملوان'),
  (9, 'Larbaa', 'الأربعاء'),
  (9, 'Meftah', 'مفتاح'),
  (9, 'Mouzaia', 'موزاية'),
  (9, 'Oued  Djer', 'وادي جر'),
  (9, 'Oued El Alleug', 'وادي العلايق'),
  (9, 'Ouled Slama', 'اولاد سلامة'),
  (9, 'Ouled Yaich', 'أولاد يعيش'),
  (9, 'Souhane', 'صوحان'),
  (9, 'Soumaa', 'الصومعة'),
  (10, 'Aghbalou', 'أغبالو'),
  (10, 'Ahl El Ksar', 'أهل القصر'),
  (10, 'Ain El Hadjar', 'عين الحجر'),
  (10, 'Ain Laloui', 'عين العلوي'),
  (10, 'Ain Turk', 'عين الترك'),
  (10, 'Ain-Bessem', 'عين بسام'),
  (10, 'Ait Laaziz', 'أيت لعزيز'),
  (10, 'Aomar', 'أعمر'),
  (10, 'Ath Mansour', 'آث  منصور'),
  (10, 'Bechloul', 'بشلول'),
  (10, 'Bir Ghbalou', 'بئر غبالو'),
  (10, 'Bordj Okhriss', 'برج أوخريص'),
  (10, 'Bouderbala', 'بودربالة'),
  (10, 'Bouira', 'البويرة'),
  (10, 'Boukram', 'بوكرم'),
  (10, 'Chorfa', 'شرفة'),
  (10, 'Dechmia', 'الدشمية'),
  (10, 'Dirah', 'ديرة'),
  (10, 'Djebahia', 'جباحية'),
  (10, 'El Adjiba', 'العجيبة'),
  (10, 'El Asnam', 'الأسنام'),
  (10, 'El Hachimia', 'الهاشمية'),
  (10, 'El Khabouzia', 'الخبوزية'),
  (10, 'El-Hakimia', 'الحاكمية'),
  (10, 'El-Mokrani', 'المقراني'),
  (10, 'Guerrouma', 'قرومة'),
  (10, 'Hadjera Zerga', 'الحجرة الزرقاء'),
  (10, 'Haizer', 'حيزر'),
  (10, 'Hanif', 'حنيف'),
  (10, 'Kadiria', 'قادرية'),
  (10, 'Lakhdaria', 'الأخضرية'),
  (10, 'M Chedallah', 'أمشدالة'),
  (10, 'Maala', 'معلة'),
  (10, 'Maamora', 'المعمورة'),
  (10, 'Mezdour', 'مزدور'),
  (10, 'Oued El Berdi', 'وادي البردي'),
  (10, 'Ouled Rached', 'أولاد راشد'),
  (10, 'Raouraoua', 'روراوة'),
  (10, 'Ridane', 'ريدان'),
  (10, 'Saharidj', 'سحاريج'),
  (10, 'Souk El Khemis', 'سوق الخميس'),
  (10, 'Sour El Ghozlane', 'سور الغزلان'),
  (10, 'Taghzout', 'تاغزوت'),
  (10, 'Taguedite', 'تاقديت'),
  (10, 'Z''barbar (El Isseri )', 'زبربر'),
  (11, 'Abelsa', 'ابلسة'),
  (11, 'Ain Amguel', 'عين امقل'),
  (11, 'Idles', 'أدلس'),
  (11, 'Tamanrasset', 'تمنراست'),
  (11, 'Tazrouk', 'تاظروك'),
  (12, 'Ain Zerga', 'عين الزرقاء'),
  (12, 'Bedjene', 'بجن'),
  (12, 'Bekkaria', 'بكارية'),
  (12, 'Bir Dheheb', 'بئر الذهب'),
  (12, 'Bir Mokkadem', 'بئر مقدم'),
  (12, 'Bir-El-Ater', 'بئر العاتر'),
  (12, 'Boukhadra', 'بوخضرة'),
  (12, 'Boulhaf Dyr', 'بولحاف الدير'),
  (12, 'Cheria', 'الشريعة'),
  (12, 'El Kouif', 'الكويف'),
  (12, 'El Malabiod', 'الماء الابيض'),
  (12, 'El Meridj', 'المريج'),
  (12, 'El Mezeraa', 'المزرعة'),
  (12, 'El Ogla', 'العقلة'),
  (12, 'El Ogla El Malha', 'العقلة المالحة'),
  (12, 'El-Aouinet', 'العوينات'),
  (12, 'El-Houidjbet', 'الحويجبات'),
  (12, 'Ferkane', 'فركان'),
  (12, 'Guorriguer', 'قريقر'),
  (12, 'Hammamet', 'الحمامات'),
  (12, 'Morsott', 'مرسط'),
  (12, 'Negrine', 'نقرين'),
  (12, 'Ouenza', 'الونزة'),
  (12, 'Oum Ali', 'أم علي'),
  (12, 'Saf Saf El Ouesra', 'صفصاف الوسرى'),
  (12, 'Stah Guentis', 'سطح قنطيس'),
  (12, 'Tebessa', 'تبسة'),
  (12, 'Telidjen', 'ثليجان'),
  (13, 'Ain Fetah', 'عين فتاح'),
  (13, 'Ain Fezza', 'عين فزة'),
  (13, 'Ain Ghoraba', 'عين غرابة'),
  (13, 'Ain Kebira', 'عين الكبيرة'),
  (13, 'Ain Nehala', 'عين النحالة'),
  (13, 'Ain Tellout', 'عين تالوت'),
  (13, 'Ain Youcef', 'عين يوسف'),
  (13, 'Amieur', 'عمير'),
  (13, 'Azail', 'العزايل'),
  (13, 'Bab El Assa', 'باب العسة'),
  (13, 'Beni Bahdel', 'بني بهدل'),
  (13, 'Beni Boussaid', 'بني بوسعيد'),
  (13, 'Beni Khellad', 'بني خلاد'),
  (13, 'Beni Mester', 'بني مستر'),
  (13, 'Beni Ouarsous', 'بني وارسوس'),
  (13, 'Beni Smiel', 'بني صميل'),
  (13, 'Beni Snous', 'بني سنوس'),
  (13, 'Bensekrane', 'بن سكران'),
  (13, 'Bouhlou', 'بوحلو'),
  (13, 'Bouihi', 'البويهي'),
  (13, 'Chetouane', 'شتوان'),
  (13, 'Dar Yaghmoracen', 'دار يغمراسن'),
  (13, 'Djebala', 'جبالة'),
  (13, 'El Aricha', 'العريشة'),
  (13, 'El Fehoul', 'الفحول'),
  (13, 'El Gor', 'القور'),
  (13, 'Fellaoucene', 'فلاوسن'),
  (13, 'Ghazaouet', 'الغزوات'),
  (13, 'Hammam Boughrara', 'حمام بوغرارة'),
  (13, 'Hennaya', 'الحناية'),
  (13, 'Honnaine', 'هنين'),
  (13, 'M''sirda Fouaga', 'مسيردة الفواقة'),
  (13, 'Maghnia', 'مغنية'),
  (13, 'Mansourah', 'منصورة'),
  (13, 'Marsa Ben M''hidi', 'مرسى بن مهيدي'),
  (13, 'Nedroma', 'ندرومة'),
  (13, 'Oued Lakhdar', 'وادي الخضر'),
  (13, 'Ouled Mimoun', 'أولاد ميمون'),
  (13, 'Ouled Riyah', 'أولاد رياح'),
  (13, 'Remchi', 'الرمشي'),
  (13, 'Sabra', 'صبرة'),
  (13, 'Sebbaa Chioukh', 'سبعة شيوخ'),
  (13, 'Sebdou', 'سبدو'),
  (13, 'Sidi Abdelli', 'سيدي العبدلي'),
  (13, 'Sidi Djillali', 'سيدي الجيلالي'),
  (13, 'Sidi Medjahed', 'سيدي مجاهد'),
  (13, 'Souahlia', 'السواحلية'),
  (13, 'Souani', 'السواني'),
  (13, 'Souk Tleta', 'سوق الثلاثاء'),
  (13, 'Terny Beni Hediel', 'تيرني بني هديل'),
  (13, 'Tianet', 'تيانت'),
  (13, 'Tlemcen', 'تلمسان'),
  (13, 'Zenata', 'زناتة'),
  (14, 'Ain Bouchekif', 'عين بوشقيف'),
  (14, 'Ain Deheb', 'عين الذهب'),
  (14, 'Ain Dzarit', 'عين دزاريت'),
  (14, 'Ain El Hadid', 'عين الحديد'),
  (14, 'Ain Kermes', 'عين كرمس'),
  (14, 'Bougara', 'بوقرة'),
  (14, 'Chehaima', 'شحيمة'),
  (14, 'Dahmouni', 'دحموني'),
  (14, 'Djebilet Rosfa', 'جبيلات الرصفاء'),
  (14, 'Djillali Ben Amar', 'جيلالي بن عمار'),
  (14, 'Faidja', 'الفايجة'),
  (14, 'Frenda', 'فرندة'),
  (14, 'Guertoufa', 'قرطوفة'),
  (14, 'Hamadia', 'حمادية'),
  (14, 'Ksar Chellala', 'قصر الشلالة'),
  (14, 'Madna', 'مادنة'),
  (14, 'Mahdia', 'مهدية'),
  (14, 'Mechraa Safa', 'مشرع الصفا'),
  (14, 'Medrissa', 'مدريسة'),
  (14, 'Medroussa', 'مدروسة'),
  (14, 'Meghila', 'مغيلة'),
  (14, 'Mellakou', 'ملاكو'),
  (14, 'Nadorah', 'الناظورة'),
  (14, 'Naima', 'النعيمة'),
  (14, 'Oued Lilli', 'وادي ليلي'),
  (14, 'Rahouia', 'الرحوية'),
  (14, 'Rechaiga', 'الرشايقة'),
  (14, 'Sebaine', 'السبعين'),
  (14, 'Sebt', 'السبت'),
  (14, 'Serghine', 'سرغين'),
  (14, 'Si Abdelghani', 'سي عبد الغني'),
  (14, 'Sidi Abderrahmane', 'سيدي عبد الرحمن'),
  (14, 'Sidi Ali Mellal', 'سيدي علي ملال'),
  (14, 'Sidi Bakhti', 'سيدي بختي'),
  (14, 'Sidi Hosni', 'سيدي حسني'),
  (14, 'Sougueur', 'السوقر'),
  (14, 'Tagdempt', 'تاقدمت'),
  (14, 'Takhemaret', 'تخمرت'),
  (14, 'Tiaret', 'تيارت'),
  (14, 'Tidda', 'تيدة'),
  (14, 'Tousnina', 'توسنينة'),
  (14, 'Zmalet El Emir Abdelkade', 'زمالة  الأمير عبد القادر'),
  (15, 'Abi-Youcef', 'أبي يوسف'),
  (15, 'Aghribs', 'أغريب'),
  (15, 'Agouni-Gueghrane', 'أقني قغران'),
  (15, 'Ain-El-Hammam', 'عين الحمام'),
  (15, 'Ain-Zaouia', 'عين الزاوية'),
  (15, 'Ait Aggouacha', 'أيت عقـواشة'),
  (15, 'Ait Bouaddou', 'أيت بــوادو'),
  (15, 'Ait Boumahdi', 'أيت بومهدي'),
  (15, 'Ait Khellili', 'أيت خليلي'),
  (15, 'Ait Yahia Moussa', 'أيت يحي موسى'),
  (15, 'Ait-Aissa-Mimoun', 'أيت عيسى ميمون'),
  (15, 'Ait-Chafaa', 'أيت شافع'),
  (15, 'Ait-Mahmoud', 'أيت محمود'),
  (15, 'Ait-Oumalou', 'أيت  أومالو'),
  (15, 'Ait-Toudert', 'أيت تودرت'),
  (15, 'Ait-Yahia', 'أيت يحيى'),
  (15, 'Akbil', 'اقبيل'),
  (15, 'Akerrou', 'أقرو'),
  (15, 'Assi-Youcef', 'أسي يوسف'),
  (15, 'Azazga', 'عزازقة'),
  (15, 'Azeffoun', 'أزفون'),
  (15, 'Beni Zmenzer', 'بنــــي زمنزار'),
  (15, 'Beni-Aissi', 'بني عيسي'),
  (15, 'Beni-Douala', 'بني دوالة'),
  (15, 'Beni-Yenni', 'بني يني'),
  (15, 'Beni-Zikki', 'بني زيكــي'),
  (15, 'Boghni', 'بوغني'),
  (15, 'Boudjima', 'بوجيمة'),
  (15, 'Bounouh', 'بونوح'),
  (15, 'Bouzeguene', 'بوزقــن'),
  (15, 'Draa-Ben-Khedda', 'ذراع بن خدة'),
  (15, 'Draa-El-Mizan', 'ذراع الميزان'),
  (15, 'Freha', 'فريحة'),
  (15, 'Frikat', 'فريقات'),
  (15, 'Iboudrarene', 'إبودرارن'),
  (15, 'Idjeur', 'إيجــار'),
  (15, 'Iferhounene', 'إفــرحــونان'),
  (15, 'Ifigha', 'إيفيغاء'),
  (15, 'Iflissen', 'إفليـــسن'),
  (15, 'Illilten', 'إيلـيــلتـن'),
  (15, 'Illoula Oumalou', 'إيلولة أومـــالو'),
  (15, 'Imsouhal', 'إمســوحال'),
  (15, 'Irdjen', 'إيرجـــن'),
  (15, 'Larbaa Nath Irathen', 'الأربعــاء ناث إيراثن'),
  (15, 'M''kira', 'مكيرة'),
  (15, 'Maatkas', 'معـــاتقة'),
  (15, 'Makouda', 'ماكودة'),
  (15, 'Mechtras', 'مشطراس'),
  (15, 'Mekla', 'مقــلع'),
  (15, 'Mizrana', 'ميزرانـــة'),
  (15, 'Ouacif', 'واسيف'),
  (15, 'Ouadhias', 'واضية'),
  (15, 'Ouaguenoun', 'واقنون'),
  (15, 'Sidi Namane', 'سيدي نعمان'),
  (15, 'Souama', 'صوامـــع'),
  (15, 'Souk-El-Tenine', 'سوق الإثنين'),
  (15, 'Tadmait', 'تادمايت'),
  (15, 'Tigzirt', 'تيقـزيرت'),
  (15, 'Timizart', 'تيمـيزار'),
  (15, 'Tirmitine', 'تيرمتين'),
  (15, 'Tizi N''tleta', 'تيزي نثلاثة'),
  (15, 'Tizi-Gheniff', 'تيزي غنيف'),
  (15, 'Tizi-Ouzou', 'تيزي وزو'),
  (15, 'Tizi-Rached', 'تيزي راشد'),
  (15, 'Yakourene', 'إعــكورن'),
  (15, 'Yatafene', 'يطــافن'),
  (15, 'Zekri', 'زكري'),
  (16, 'Ain Benian', 'عين بنيان'),
  (16, 'Ain Taya', 'عين طاية'),
  (16, 'Alger Centre', 'الجزائر الوسطى'),
  (16, 'Bab El Oued', 'باب الوادي'),
  (16, 'Bab Ezzouar', 'باب الزوار'),
  (16, 'Baba Hassen', 'بابا حسن'),
  (16, 'Bachedjerah', 'باش جراح'),
  (16, 'Baraki', 'براقي'),
  (16, 'Ben Aknoun', 'ابن عكنون'),
  (16, 'Beni Messous', 'بني مسوس'),
  (16, 'Bir Mourad Rais', 'بئر مراد رايس'),
  (16, 'Bir Touta', 'بئر توتة'),
  (16, 'Birkhadem', 'بئر خادم'),
  (16, 'Bologhine Ibnou Ziri', 'بولوغين بن زيري'),
  (16, 'Bordj El Bahri', 'برج البحري'),
  (16, 'Bordj El Kiffan', 'برج الكيفان'),
  (16, 'Bourouba', 'بوروبة'),
  (16, 'Bouzareah', 'بوزريعة'),
  (16, 'Casbah', 'القصبة'),
  (16, 'Cheraga', 'الشراقة'),
  (16, 'Dar El Beida', 'الدار البيضاء'),
  (16, 'Dely Ibrahim', 'دالي ابراهيم'),
  (16, 'Djasr Kasentina', 'جسر قسنطينة'),
  (16, 'Douira', 'الدويرة'),
  (16, 'Draria', 'الدرارية'),
  (16, 'El Achour', 'العاشور'),
  (16, 'El Biar', 'الابيار'),
  (16, 'El Harrach', 'الحراش'),
  (16, 'El Madania', 'المدنية'),
  (16, 'El Magharia', 'المغارية'),
  (16, 'El Marsa', 'المرسى'),
  (16, 'El Mouradia', 'المرادية'),
  (16, 'Hammamet', 'الحمامات'),
  (16, 'Herraoua', 'هراوة'),
  (16, 'Hussein Dey', 'حسين داي'),
  (16, 'Hydra', 'حيدرة'),
  (16, 'Khraissia', 'الخرايسية'),
  (16, 'Kouba', 'القبة'),
  (16, 'Les Eucalyptus', 'الكاليتوس'),
  (16, 'Maalma', 'المعالمة'),
  (16, 'Mohamed Belouzdad', 'محمد بلوزداد'),
  (16, 'Mohammadia', 'المحمدية'),
  (16, 'Oued Koriche', 'وادي قريش'),
  (16, 'Oued Smar', 'وادي السمار'),
  (16, 'Ouled Chebel', 'اولاد شبل'),
  (16, 'Ouled Fayet', 'اولاد فايت'),
  (16, 'Rahmania', 'الرحمانية'),
  (16, 'Rais Hamidou', 'الرايس حميدو'),
  (16, 'Reghaia', 'رغاية'),
  (16, 'Rouiba', 'الرويبة'),
  (16, 'Sehaoula', 'السحاولة'),
  (16, 'Sidi M''hamed', 'سيدي امحمد'),
  (16, 'Sidi Moussa', 'سيدي موسى'),
  (16, 'Souidania', 'سويدانية'),
  (16, 'Staoueli', 'سطاوالي'),
  (16, 'Tessala El Merdja', 'تسالة المرجة'),
  (16, 'Zeralda', 'زرالدة'),
  (17, 'Ain Chouhada', 'عين الشهداء'),
  (17, 'Ain El Ibel', 'عين الإبل'),
  (17, 'Ain Fekka', 'عين فقه'),
  (17, 'Ain Maabed', 'عين معبد'),
  (17, 'Ain Oussera', 'عين وسارة'),
  (17, 'Amourah', 'عمورة'),
  (17, 'Benhar', 'بنهار'),
  (17, 'Benyagoub', 'بن يعقوب'),
  (17, 'Birine', 'بيرين'),
  (17, 'Bouira Lahdab', 'بويرة الأحداب'),
  (17, 'Charef', 'الشارف'),
  (17, 'Dar Chioukh', 'دار الشيوخ'),
  (17, 'Deldoul', 'دلدول'),
  (17, 'Djelfa', 'الجلفة'),
  (17, 'Douis', 'دويس'),
  (17, 'El Guedid', 'القديد'),
  (17, 'El Idrissia', 'الادريسية'),
  (17, 'El Khemis', 'الخميس'),
  (17, 'Faidh El Botma', 'فيض البطمة'),
  (17, 'Guernini', 'قرنيني'),
  (17, 'Guettara', 'قطارة'),
  (17, 'Had Sahary', 'حد الصحاري'),
  (17, 'Hassi Bahbah', 'حاسي بحبح'),
  (17, 'Hassi El Euch', 'حاسي العش'),
  (17, 'Hassi Fedoul', 'حاسي فدول'),
  (17, 'M''liliha', 'مليليحة'),
  (17, 'Messaad', 'مسعد'),
  (17, 'Moudjebara', 'مجبارة'),
  (17, 'Oum Laadham', 'أم العظام'),
  (17, 'Sed Rahal', 'سد الرحال'),
  (17, 'Selmana', 'سلمانة'),
  (17, 'Sidi Baizid', 'سيدي بايزيد'),
  (17, 'Sidi Laadjel', 'سيدي لعجال'),
  (17, 'Taadmit', 'تعظميت'),
  (17, 'Zaafrane', 'زعفران'),
  (17, 'Zaccar', 'زكار'),
  (18, 'Bordj T''har', 'برج الطهر'),
  (18, 'Boudria Beniyadjis', 'بودريعة بني  ياجيس'),
  (18, 'Bouraoui Belhadef', 'بوراوي بلهادف'),
  (18, 'Boussif Ouled Askeur', 'بوسيف أولاد عسكر'),
  (18, 'Chahna', 'الشحنة'),
  (18, 'Chekfa', 'الشقفة'),
  (18, 'Djemaa Beni Habibi', 'الجمعة بني حبيبي'),
  (18, 'Djimla', 'جيملة'),
  (18, 'El Ancer', 'العنصر'),
  (18, 'El Aouana', 'العوانة'),
  (18, 'El Kennar Nouchfi', 'القنار نشفي'),
  (18, 'El Milia', 'الميلية'),
  (18, 'Emir Abdelkader', 'الامير عبد القادر'),
  (18, 'Erraguene Souissi', 'أراقن سويسي'),
  (18, 'Ghebala', 'غبالة'),
  (18, 'Jijel', 'جيجل'),
  (18, 'Kaous', 'قاوس'),
  (18, 'Khiri Oued Adjoul', 'خيري واد عجول'),
  (18, 'Oudjana', 'وجانة'),
  (18, 'Ouled Rabah', 'أولاد رابح'),
  (18, 'Ouled Yahia Khadrouch', 'أولاد يحيى خدروش'),
  (18, 'Selma Benziada', 'سلمى بن زيادة'),
  (18, 'Settara', 'السطارة'),
  (18, 'Sidi Abdelaziz', 'سيدي عبد العزيز'),
  (18, 'Sidi Marouf', 'سيدي معروف'),
  (18, 'Taher', 'الطاهير'),
  (18, 'Texenna', 'تاكسنة'),
  (18, 'Ziama Mansouriah', 'زيامة منصورية'),
  (19, 'Ain Abessa', 'عين عباسة'),
  (19, 'Ain Arnat', 'عين أرنات'),
  (19, 'Ain Azel', 'عين أزال'),
  (19, 'Ain El Kebira', 'عين الكبيرة'),
  (19, 'Ain Lahdjar', 'عين الحجر'),
  (19, 'Ain Oulmene', 'عين ولمان'),
  (19, 'Ain-Legradj', 'عين لقراج'),
  (19, 'Ain-Roua', 'عين الروى'),
  (19, 'Ain-Sebt', 'عين السبت'),
  (19, 'Ait Naoual Mezada', 'أيت نوال مزادة'),
  (19, 'Ait-Tizi', 'ايت تيزي'),
  (19, 'Amoucha', 'عموشة'),
  (19, 'Babor', 'بابور'),
  (19, 'Bazer-Sakra', 'بازر سكرة'),
  (19, 'Beidha Bordj', 'بيضاء برج'),
  (19, 'Bellaa', 'بلاعة'),
  (19, 'Beni Chebana', 'بني شبانة'),
  (19, 'Beni Fouda', 'بني فودة'),
  (19, 'Beni Ourtilane', 'بني ورتيلان'),
  (19, 'Beni Oussine', 'بني وسين'),
  (19, 'Beni-Aziz', 'بني عزيز'),
  (19, 'Beni-Mouhli', 'بني موحلي'),
  (19, 'Bir Haddada', 'بئر حدادة'),
  (19, 'Bir-El-Arch', 'بئر العرش'),
  (19, 'Bouandas', 'بوعنداس'),
  (19, 'Bougaa', 'بوقاعة'),
  (19, 'Bousselam', 'بوسلام'),
  (19, 'Boutaleb', 'بوطالب'),
  (19, 'Dehamcha', 'الدهامشة'),
  (19, 'Djemila', 'جميلة'),
  (19, 'Draa-Kebila', 'ذراع قبيلة'),
  (19, 'El Eulma', 'العلمة'),
  (19, 'El Ouricia', 'أوريسيا'),
  (19, 'El-Ouldja', 'الولجة'),
  (19, 'Guellal', 'قلال'),
  (19, 'Guelta Zerka', 'قلتة زرقاء'),
  (19, 'Guenzet', 'قنزات'),
  (19, 'Guidjel', 'قجال'),
  (19, 'Hamam Soukhna', 'حمام السخنة'),
  (19, 'Hamma', 'الحامة'),
  (19, 'Hammam Guergour', 'حمام قرقور'),
  (19, 'Harbil', 'حربيل'),
  (19, 'Kasr El Abtal', 'قصر الابطال'),
  (19, 'Maaouia', 'معاوية'),
  (19, 'Maouaklane', 'ماوكلان'),
  (19, 'Mezloug', 'مزلوق'),
  (19, 'Oued El Bared', 'واد البارد'),
  (19, 'Ouled Addouane', 'أولاد عدوان'),
  (19, 'Ouled Sabor', 'أولاد صابر'),
  (19, 'Ouled Si Ahmed', 'أولاد سي أحمد'),
  (19, 'Ouled Tebben', 'أولاد تبان'),
  (19, 'Rosfa', 'الرصفة'),
  (19, 'Salah Bey', 'صالح باي'),
  (19, 'Serdj-El-Ghoul', 'سرج الغول'),
  (19, 'Setif', 'سطيف'),
  (19, 'Tachouda', 'تاشودة'),
  (19, 'Tala-Ifacene', 'تالة إيفاسن'),
  (19, 'Taya', 'الطاية'),
  (19, 'Tella', 'التلة'),
  (19, 'Tizi N''bechar', 'تيزي نبشار'),
  (20, 'Ain El Hadjar', 'عين الحجر'),
  (20, 'Ain Sekhouna', 'عين السخونة'),
  (20, 'Ain Soltane', 'عين السلطان'),
  (20, 'Doui Thabet', 'دوي ثابت'),
  (20, 'El Hassasna', 'الحساسنة'),
  (20, 'Hounet', 'هونت'),
  (20, 'Maamora', 'المعمورة'),
  (20, 'Moulay Larbi', 'مولاي العربي'),
  (20, 'Ouled Brahim', 'أولاد إبراهيم'),
  (20, 'Ouled Khaled', 'أولاد خالد'),
  (20, 'Saida', 'سعيدة'),
  (20, 'Sidi Ahmed', 'سيدي احمد'),
  (20, 'Sidi Amar', 'سيدي عمر'),
  (20, 'Sidi Boubekeur', 'سيدي بوبكر'),
  (20, 'Tircine', 'تيرسين'),
  (20, 'Youb', 'يوب'),
  (21, 'Ain Bouziane', 'عين بوزيان'),
  (21, 'Ain Charchar', 'عين شرشار'),
  (21, 'Ain Kechra', 'عين قشرة'),
  (21, 'Ain Zouit', 'عين زويت'),
  (21, 'Azzaba', 'عزابة'),
  (21, 'Bekkouche Lakhdar', 'بكوش لخضر'),
  (21, 'Ben Azzouz', 'بن عزوز'),
  (21, 'Beni Bechir', 'بني بشير'),
  (21, 'Beni Oulbane', 'بني ولبان'),
  (21, 'Beni Zid', 'بني زيد'),
  (21, 'Bin El Ouiden', 'بين الويدان'),
  (21, 'Bouchetata', 'بوشطاطة'),
  (21, 'Cheraia', 'الشرايع'),
  (21, 'Collo', 'القل'),
  (21, 'Djendel Saadi Mohamed', 'جندل سعدي محمد'),
  (21, 'El Arrouch', 'الحروش'),
  (21, 'El Ghedir', 'الغدير'),
  (21, 'El Hadaiek', 'الحدائق'),
  (21, 'El Marsa', 'المرسى'),
  (21, 'Emjez Edchich', 'مجاز الدشيش'),
  (21, 'Es Sebt', 'السبت'),
  (21, 'Filfila', 'فلفلة'),
  (21, 'Hammadi Krouma', 'حمادي كرومة'),
  (21, 'Kanoua', 'قنواع'),
  (21, 'Kerkara', 'الكركرة'),
  (21, 'Khenag Maoune', 'خناق مايو'),
  (21, 'Oued Zhour', 'وادي الزهور'),
  (21, 'Ouldja Boulbalout', 'الولجة بولبلوط'),
  (21, 'Ouled Attia', 'أولاد عطية'),
  (21, 'Ouled Habbaba', 'أولاد حبابة'),
  (21, 'Oum Toub', 'أم الطوب'),
  (21, 'Ramdane Djamel', 'رمضان جمال'),
  (21, 'Salah Bouchaour', 'صالح بو الشعور'),
  (21, 'Sidi Mezghiche', 'سيدي مزغيش'),
  (21, 'Skikda', 'سكيكدة'),
  (21, 'Tamalous', 'تمالوس'),
  (21, 'Zerdezas', 'زردازة'),
  (21, 'Zitouna', 'الزيتونة'),
  (22, 'Ain El Berd', 'عين البرد'),
  (22, 'Ain Kada', 'عين قادة'),
  (22, 'Ain Thrid', 'عين الثريد'),
  (22, 'Ain Tindamine', 'عين تندمين'),
  (22, 'Ain- Adden', 'عين أدن'),
  (22, 'Amarnas', 'العمارنة'),
  (22, 'Bedrabine El Mokrani', 'بضرابين المقراني'),
  (22, 'Belarbi', 'بلعربي'),
  (22, 'Ben Badis', 'بن باديس'),
  (22, 'Benachiba Chelia', 'بن عشيبة شلية'),
  (22, 'Bir El Hammam', 'بئر الحمام'),
  (22, 'Boudjebaa El Bordj', 'بوجبهة البرج'),
  (22, 'Boukhanefis', 'بوخنفيس'),
  (22, 'Chetouane Belaila', 'شيطوان البلايلة'),
  (22, 'Dhaya', 'الضاية'),
  (22, 'El Hacaiba', 'الحصيبة'),
  (22, 'Hassi Dahou', 'حاسي دحو'),
  (22, 'Hassi Zahana', 'حاسي زهانة'),
  (22, 'Lamtar', 'لمطار'),
  (22, 'M''cid', 'مسيد'),
  (22, 'Makedra', 'مكدرة'),
  (22, 'Marhoum', 'مرحوم'),
  (22, 'Merine', 'مرين'),
  (22, 'Mezaourou', 'مزاورو'),
  (22, 'Mostefa  Ben Brahim', 'مصطفى بن ابراهيم'),
  (22, 'Moulay Slissen', 'مولاي سليسن'),
  (22, 'Oued Sebaa', 'وادي السبع'),
  (22, 'Oued Sefioun', 'وادي سفيون'),
  (22, 'Oued Taourira', 'وادي تاوريرة'),
  (22, 'Ras El Ma', 'راس الماء'),
  (22, 'Redjem Demouche', 'رجم دموش'),
  (22, 'Sehala Thaoura', 'السهالة الثورة'),
  (22, 'Sfisef', 'سفيزف'),
  (22, 'Sidi Ali Benyoub', 'سيدي علي بن يوب'),
  (22, 'Sidi Ali Boussidi', 'سيدي علي بوسيدي'),
  (22, 'Sidi Bel-Abbes', 'سيدي بلعباس'),
  (22, 'Sidi Brahim', 'سيدي ابراهيم'),
  (22, 'Sidi Chaib', 'سيدي شعيب'),
  (22, 'Sidi Dahou Zairs', 'سيدي دحو الزاير'),
  (22, 'Sidi Hamadouche', 'سيدي حمادوش'),
  (22, 'Sidi Khaled', 'سيدي خالد'),
  (22, 'Sidi Lahcene', 'سيدي لحسن'),
  (22, 'Sidi Yacoub', 'سيدي يعقوب'),
  (22, 'Tabia', 'طابية'),
  (22, 'Taoudmout', 'تاودموت'),
  (22, 'Tefessour', 'تفسور'),
  (22, 'Teghalimet', 'تغاليمت'),
  (22, 'Telagh', 'تلاغ'),
  (22, 'Tenira', 'تنيرة'),
  (22, 'Tessala', 'تسالة'),
  (22, 'Tilmouni', 'تلموني'),
  (22, 'Zerouala', 'زروالة'),
  (23, 'Ain El Berda', 'عين الباردة'),
  (23, 'Annaba', 'عنابة'),
  (23, 'Berrahal', 'برحال'),
  (23, 'Chetaibi', 'شطايبي'),
  (23, 'Cheurfa', 'الشرفة'),
  (23, 'El Bouni', 'البوني'),
  (23, 'El Eulma', 'العلمة'),
  (23, 'El Hadjar', 'الحجار'),
  (23, 'Oued El Aneb', 'واد العنب'),
  (23, 'Seraidi', 'سرايدي'),
  (23, 'Sidi Amar', 'سيدي عمار'),
  (23, 'Treat', 'التريعات'),
  (24, 'Ain Ben Beida', 'عين بن بيضاء'),
  (24, 'Ain Larbi', 'عين العربي'),
  (24, 'Ain Makhlouf', 'عين مخلوف'),
  (24, 'Ain Regada', 'عين رقادة'),
  (24, 'Ain Sandel', 'عين صندل'),
  (24, 'Belkheir', 'بلخير'),
  (24, 'Bendjarah', 'بن جراح'),
  (24, 'Beni Mezline', 'بني مزلين'),
  (24, 'Bordj Sabath', 'برج صباط'),
  (24, 'Bou Hachana', 'بوحشانة'),
  (24, 'Bou Hamdane', 'بوحمدان'),
  (24, 'Bouati Mahmoud', 'بوعاتي محمود'),
  (24, 'Bouchegouf', 'بوشقوف'),
  (24, 'Boumahra Ahmed', 'بومهرة أحمد'),
  (24, 'Dahouara', 'الدهوارة'),
  (24, 'Djeballah Khemissi', 'جبالة الخميسي'),
  (24, 'El Fedjoudj', 'الفجوج'),
  (24, 'Guelaat Bou Sbaa', 'قلعة بوصبع'),
  (24, 'Guelma', 'قالمة'),
  (24, 'Hammam Debagh', 'حمام دباغ'),
  (24, 'Hammam N''bail', 'حمام النبايل'),
  (24, 'Heliopolis', 'هيليوبوليس'),
  (24, 'Houari Boumedienne', 'هواري بومدين'),
  (24, 'Khezaras', 'لخزارة'),
  (24, 'Medjez Amar', 'مجاز عمار'),
  (24, 'Medjez Sfa', 'مجاز الصفاء'),
  (24, 'Nechmaya', 'نشماية'),
  (24, 'Oued Cheham', 'وادي الشحم'),
  (24, 'Oued Ferragha', 'وادي فراغة'),
  (24, 'Oued Zenati', 'وادي الزناتي'),
  (24, 'Ras El Agba', 'رأس العقبة'),
  (24, 'Roknia', 'الركنية'),
  (24, 'Sellaoua Announa', 'سلاوة عنونة'),
  (24, 'Tamlouka', 'تاملوكة'),
  (25, 'Ain Abid', 'عين عبيد'),
  (25, 'Ain Smara', 'عين السمارة'),
  (25, 'Ben Badis', 'أبن باديس الهرية'),
  (25, 'Beni Hamidane', 'بني حميدان'),
  (25, 'Constantine', 'قسنطينة'),
  (25, 'Didouche Mourad', 'ديدوش مراد'),
  (25, 'El Khroub', 'الخروب'),
  (25, 'Hamma Bouziane', 'حامة بوزيان'),
  (25, 'Ibn Ziad', 'ابن زياد'),
  (25, 'Messaoud Boudjeriou', 'بوجريو مسعود'),
  (25, 'Ouled Rahmoun', 'أولاد رحمون'),
  (25, 'Zighoud Youcef', 'زيغود يوسف'),
  (26, 'Ain Boucif', 'عين بوسيف'),
  (26, 'Ain Ouksir', 'عين اقصير'),
  (26, 'Aissaouia', 'العيساوية'),
  (26, 'Aziz', 'عزيز'),
  (26, 'Baata', 'بعطة'),
  (26, 'Ben Chicao', 'بن شكاو'),
  (26, 'Beni Slimane', 'بني سليمان'),
  (26, 'Berrouaghia', 'البرواقية'),
  (26, 'Bir Ben Laabed', 'بئر بن عابد'),
  (26, 'Boghar', 'بوغار'),
  (26, 'Bouaiche', 'بوعيش'),
  (26, 'Bouaichoune', 'بوعيشون'),
  (26, 'Bouchrahil', 'بوشراحيل'),
  (26, 'Boughzoul', 'بوغزول'),
  (26, 'Bouskene', 'بوسكن'),
  (26, 'Chabounia', 'الشهبونية'),
  (26, 'Chelalet El Adhaoura', 'شلالة العذاورة'),
  (26, 'Cheniguel', 'شنيقل'),
  (26, 'Derrag', 'دراق'),
  (26, 'Djouab', 'جواب'),
  (26, 'Draa Esmar', 'ذراع السمار'),
  (26, 'El Azizia', 'العزيزية'),
  (26, 'El Guelbelkebir', 'القلب الكبير'),
  (26, 'El Hamdania', 'الحمدانية'),
  (26, 'El Haoudane', 'الحوضان'),
  (26, 'El Omaria', 'العمارية'),
  (26, 'El Ouinet', 'العوينات'),
  (26, 'Hannacha', 'حناشة'),
  (26, 'Kef Lakhdar', 'الكاف الاخضر'),
  (26, 'Khams Djouamaa', 'خمس جوامع'),
  (26, 'Ksar El Boukhari', 'قصر البخاري'),
  (26, 'M''fatha', 'مفاتحة'),
  (26, 'Maghraoua', 'مغراوة'),
  (26, 'Medea', 'المدية'),
  (26, 'Medjebar', 'مجبر'),
  (26, 'Mezerana', 'مزغنة'),
  (26, 'Mihoub', 'ميهوب'),
  (26, 'Ouamri', 'عوامري'),
  (26, 'Oued Harbil', 'وادي حربيل'),
  (26, 'Ouled Antar', 'أولاد عنتر'),
  (26, 'Ouled Bouachra', 'أولاد بوعشرة'),
  (26, 'Ouled Brahim', 'أولاد إبراهيم'),
  (26, 'Ouled Deid', 'أولاد دايد'),
  (26, 'Ouled Emaaraf', 'أولاد امعرف'),
  (26, 'Ouled Hellal', 'أولاد هلال'),
  (26, 'Oum El Djellil', 'أم الجليل'),
  (26, 'Ouzera', 'وزرة'),
  (26, 'Rebaia', 'الربعية'),
  (26, 'Saneg', 'السانق'),
  (26, 'Sedraya', 'سدراية'),
  (26, 'Seghouane', 'سغوان'),
  (26, 'Si Mahdjoub', 'سي المحجوب'),
  (26, 'Sidi Demed', 'سيدي دامد'),
  (26, 'Sidi Naamane', 'سيدي نعمان'),
  (26, 'Sidi Rabie', 'سيدي الربيع'),
  (26, 'Sidi Zahar', 'سيدي زهار'),
  (26, 'Sidi Ziane', 'سيدي زيان'),
  (26, 'Souagui', 'السواقي'),
  (26, 'Tablat', 'تابلاط'),
  (26, 'Tafraout', 'تفراوت'),
  (26, 'Tamesguida', 'تمسقيدة'),
  (26, 'Tizi Mahdi', 'تيزي مهدي'),
  (26, 'Tletat Ed Douair', 'ثلاث دوائر'),
  (26, 'Zoubiria', 'الزبيرية'),
  (27, 'Achaacha', 'عشعاشة'),
  (27, 'Ain-Boudinar', 'عين بودينار'),
  (27, 'Ain-Nouissy', 'عين نويسي'),
  (27, 'Ain-Sidi Cherif', 'عين سيدي الشريف'),
  (27, 'Ain-Tedles', 'عين تادلس'),
  (27, 'Benabdelmalek Ramdane', 'بن عبد المالك رمضان'),
  (27, 'Bouguirat', 'بوقيراط'),
  (27, 'Fornaka', 'فرناقة'),
  (27, 'Hadjadj', 'حجاج'),
  (27, 'Hassi Mameche', 'حاسي ماماش'),
  (27, 'Hassiane', 'الحسيان (بني ياحي'),
  (27, 'Khadra', 'خضرة'),
  (27, 'Kheir-Eddine', 'خير الدين'),
  (27, 'Mansourah', 'منصورة'),
  (27, 'Mazagran', 'مزغران'),
  (27, 'Mesra', 'ماسرة'),
  (27, 'Mostaganem', 'مستغانم'),
  (27, 'Nekmaria', 'نكمارية'),
  (27, 'Oued El Kheir', 'وادي الخير'),
  (27, 'Ouled Boughalem', 'أولاد بوغالم'),
  (27, 'Ouled-Maalah', 'أولاد مع الله'),
  (27, 'Safsaf', 'صفصاف'),
  (27, 'Sayada', 'صيادة'),
  (27, 'Sidi Ali', 'سيدي علي'),
  (27, 'Sidi Belaattar', 'سيدي بلعطار'),
  (27, 'Sidi-Lakhdar', 'سيدي لخضر'),
  (27, 'Sirat', 'سيرات'),
  (27, 'Souaflia', 'السوافلية'),
  (27, 'Sour', 'سور'),
  (27, 'Stidia', 'ستيدية'),
  (27, 'Tazgait', 'تزقايت'),
  (27, 'Touahria', 'الطواهرية'),
  (28, 'Ain El Hadjel', 'عين الحجل'),
  (28, 'Ain El Melh', 'عين الملح'),
  (28, 'Ain Fares', 'عين فارس'),
  (28, 'Ain Khadra', 'عين الخضراء'),
  (28, 'Ain Rich', 'عين الريش'),
  (28, 'Belaiba', 'بلعايبة'),
  (28, 'Ben Srour', 'بن سرور'),
  (28, 'Beni Ilmane', 'بني يلمان'),
  (28, 'Benzouh', 'بن زوه'),
  (28, 'Berhoum', 'برهوم'),
  (28, 'Bir Foda', 'بئر فضة'),
  (28, 'Bou Saada', 'بوسعادة'),
  (28, 'Bouti Sayeh', 'بوطي السايح'),
  (28, 'Chellal', 'شلال'),
  (28, 'Dehahna', 'دهاهنة'),
  (28, 'Djebel Messaad', 'جبل مساعد'),
  (28, 'El Hamel', 'الهامل'),
  (28, 'El Houamed', 'الحوامد'),
  (28, 'Hammam Dalaa', 'حمام الضلعة'),
  (28, 'Khettouti Sed-El-Jir', 'خطوطي سد الجير'),
  (28, 'Khoubana', 'خبانة'),
  (28, 'M''cif', 'مسيف'),
  (28, 'M''sila', 'المسيلة'),
  (28, 'M''tarfa', 'المطارفة'),
  (28, 'Maadid', 'المعاضيد'),
  (28, 'Maarif', 'معاريف'),
  (28, 'Magra', 'مقرة'),
  (28, 'Medjedel', 'امجدل'),
  (28, 'Menaa', 'مناعة'),
  (28, 'Mohamed Boudiaf', 'محمد بوضياف'),
  (28, 'Ouanougha', 'ونوغة'),
  (28, 'Ouled Addi Guebala', 'أولاد عدي لقبالة'),
  (28, 'Ouled Derradj', 'أولاد دراج'),
  (28, 'Ouled Madhi', 'أولاد ماضي'),
  (28, 'Ouled Mansour', 'أولاد منصور'),
  (28, 'Ouled Sidi Brahim', 'أولاد سيدي ابراهيم'),
  (28, 'Ouled Slimane', 'أولاد سليمان'),
  (28, 'Oulteme', 'ولتام'),
  (28, 'Sidi Aissa', 'سيدي عيسى'),
  (28, 'Sidi Ameur', 'سيدي عامر'),
  (28, 'Sidi Hadjeres', 'سيدي هجرس'),
  (28, 'Sidi M''hamed', 'سيدي امحمد'),
  (28, 'Slim', 'سليم'),
  (28, 'Souamaa', 'السوامع'),
  (28, 'Tamsa', 'تامسة'),
  (28, 'Tarmount', 'تارمونت'),
  (28, 'Zarzour', 'زرزور'),
  (29, 'Ain Fares', 'عين فارس'),
  (29, 'Ain Fekan', 'عين فكان'),
  (29, 'Ain Ferah', 'عين فراح'),
  (29, 'Ain Frass', 'عين أفرص'),
  (29, 'Alaimia', 'العلايمية'),
  (29, 'Aouf', 'عوف'),
  (29, 'Benian', 'بنيان'),
  (29, 'Bou Henni', 'بوهني'),
  (29, 'Bouhanifia', 'بوحنيفية'),
  (29, 'Chorfa', 'الشرفاء'),
  (29, 'El Bordj', 'البرج'),
  (29, 'El Gaada', 'القعدة'),
  (29, 'El Ghomri', 'الغمري'),
  (29, 'El Gueitena', 'القطنة'),
  (29, 'El Hachem', 'الحشم'),
  (29, 'El Keurt', 'القرط'),
  (29, 'El Mamounia', 'المأمونية'),
  (29, 'El Menaouer', 'المنور'),
  (29, 'Ferraguig', 'فراقيق'),
  (29, 'Froha', 'فروحة'),
  (29, 'Gharrous', 'غروس'),
  (29, 'Ghriss', 'غريس'),
  (29, 'Guerdjoum', 'قرجوم'),
  (29, 'Hacine', 'حسين'),
  (29, 'Khalouia', 'خلوية'),
  (29, 'Makhda', 'ماقضة'),
  (29, 'Maoussa', 'ماوسة'),
  (29, 'Mascara', 'معسكر'),
  (29, 'Matemore', 'المطمور'),
  (29, 'Mocta-Douz', 'مقطع الدوز'),
  (29, 'Mohammadia', 'المحمدية'),
  (29, 'Nesmot', 'نسمط'),
  (29, 'Oggaz', 'عقاز'),
  (29, 'Oued El Abtal', 'وادي الأبطال'),
  (29, 'Oued Taria', 'وادي التاغية'),
  (29, 'Ras El Ain Amirouche', 'رأس عين عميروش'),
  (29, 'Sedjerara', 'سجرارة'),
  (29, 'Sehailia', 'السهايلية'),
  (29, 'Sidi Abdeldjebar', 'سيدي عبد الجبار'),
  (29, 'Sidi Abdelmoumene', 'سيدي عبد المومن'),
  (29, 'Sidi Boussaid', 'سيدي بوسعيد'),
  (29, 'Sidi Kada', 'سيدي قادة'),
  (29, 'Sig', 'سيق'),
  (29, 'Tighennif', 'تيغنيف'),
  (29, 'Tizi', 'تيزي'),
  (29, 'Zahana', 'زهانة'),
  (29, 'Zelamta', 'زلامطة'),
  (30, 'Ain Beida', 'عين البيضاء'),
  (30, 'El Borma', 'البرمة'),
  (30, 'Hassi Ben Abdellah', 'حاسي بن عبد الله'),
  (30, 'Hassi Messaoud', 'حاسي مسعود'),
  (30, 'N''goussa', 'انقوسة'),
  (30, 'Ouargla', 'ورقلة'),
  (30, 'Rouissat', 'الرويسات'),
  (30, 'Sidi Khouiled', 'سيدي خويلد'),
  (31, 'Ain Biya', 'عين البية'),
  (31, 'Ain Kerma', 'عين الكرمة'),
  (31, 'Ain Turk', 'عين الترك'),
  (31, 'Arzew', 'أرزيو'),
  (31, 'Ben Freha', 'بن فريحة'),
  (31, 'Bethioua', 'بطيوة'),
  (31, 'Bir El Djir', 'بئر الجير'),
  (31, 'Boufatis', 'بوفاتيس'),
  (31, 'Bousfer', 'بوسفر'),
  (31, 'Boutlelis', 'بوتليليس'),
  (31, 'El Ancor', 'العنصر'),
  (31, 'El Braya', 'البراية'),
  (31, 'El Kerma', 'الكرمة'),
  (31, 'Es Senia', 'السانية'),
  (31, 'Gdyel', 'قديل'),
  (31, 'Hassi Ben Okba', 'حاسي بن عقبة'),
  (31, 'Hassi Bounif', 'حاسي بونيف'),
  (31, 'Hassi Mefsoukh', 'حاسي مفسوخ'),
  (31, 'Marsat El Hadjadj', 'مرسى الحجاج'),
  (31, 'Mers El Kebir', 'المرسى الكبير'),
  (31, 'Messerghin', 'مسرغين'),
  (31, 'Oran', 'وهران'),
  (31, 'Oued Tlelat', 'وادي تليلات'),
  (31, 'Sidi Ben Yebka', 'سيدي بن يبقى'),
  (31, 'Sidi Chami', 'سيدي الشحمي'),
  (31, 'Tafraoui', 'طفراوي'),
  (32, 'Ain El Orak', 'عين العراك'),
  (32, 'Arbaouat', 'اربوات'),
  (32, 'Boualem', 'بوعلام'),
  (32, 'Bougtoub', 'بوقطب'),
  (32, 'Boussemghoun', 'بوسمغون'),
  (32, 'Brezina', 'بريزينة'),
  (32, 'Cheguig', 'الشقيق'),
  (32, 'Chellala', 'شلالة'),
  (32, 'El Bayadh', 'البيض'),
  (32, 'El Bnoud', 'البنود'),
  (32, 'El Kheiter', 'الخيثر'),
  (32, 'El Mehara', 'المحرة'),
  (32, 'Ghassoul', 'الغاسول'),
  (32, 'Kef El Ahmar', 'الكاف الأحمر'),
  (32, 'Krakda', 'كراكدة'),
  (32, 'Labiodh Sidi Cheikh', 'الأبيض سيدي الشيخ'),
  (32, 'Rogassa', 'رقاصة'),
  (32, 'Sidi Ameur', 'سيدي عامر'),
  (32, 'Sidi Slimane', 'سيدي سليمان'),
  (32, 'Sidi Tiffour', 'سيدي طيفور'),
  (32, 'Stitten', 'ستيتن'),
  (32, 'Tousmouline', 'توسمولين'),
  (33, 'Bordj Omar Driss', 'برج عمر إدريس'),
  (33, 'Debdeb', 'دبداب'),
  (33, 'Illizi', 'إيليزي'),
  (33, 'In Amenas', 'إن أمناس'),
  (34, 'Ain Taghrout', 'عين تاغروت'),
  (34, 'Ain Tesra', 'عين تسرة'),
  (34, 'B. B. Arreridj', 'برج بوعريرج'),
  (34, 'Belimour', 'بليمور'),
  (34, 'Ben Daoud', 'بن داود'),
  (34, 'Bir Kasdali', 'بئر قاصد علي'),
  (34, 'Bordj Ghedir', 'برج الغدير'),
  (34, 'Bordj Zemmoura', 'برج زمورة'),
  (34, 'Colla', 'القلة'),
  (34, 'Djaafra', 'جعافرة'),
  (34, 'El Achir', 'الياشير'),
  (34, 'El Annasseur', 'العناصر'),
  (34, 'El Euch', 'العش'),
  (34, 'El M''hir', 'المهير'),
  (34, 'El Main', 'الماين'),
  (34, 'Elhammadia', 'الحمادية'),
  (34, 'Ghailasa', 'غيلاسة'),
  (34, 'Haraza', 'حرازة'),
  (34, 'Hasnaoua', 'حسناوة'),
  (34, 'Khelil', 'خليل'),
  (34, 'Ksour', 'القصور'),
  (34, 'Mansoura', 'المنصورة'),
  (34, 'Medjana', 'مجانة'),
  (34, 'Ouled Brahem', 'أولاد أبراهم'),
  (34, 'Ouled Dahmane', 'أولاد دحمان'),
  (34, 'Ouled Sidi-Brahim', 'أولاد سيدي ابراهيم'),
  (34, 'Rabta', 'الرابطة'),
  (34, 'Ras El Oued', 'رأس الوادي'),
  (34, 'Sidi-Embarek', 'سيدي أمبارك'),
  (34, 'Taglait', 'تقلعيت'),
  (34, 'Tassamert', 'تسامرت'),
  (34, 'Tefreg', 'تفرق'),
  (34, 'Teniet En Nasr', 'ثنية النصر'),
  (34, 'Tixter', 'تيكستار'),
  (35, 'Afir', 'أعفير'),
  (35, 'Ammal', 'عمال'),
  (35, 'Baghlia', 'بغلية'),
  (35, 'Ben Choud', 'بن شود'),
  (35, 'Beni Amrane', 'بني عمران'),
  (35, 'Bordj Menaiel', 'برج منايل'),
  (35, 'Boudouaou', 'بودواو'),
  (35, 'Boudouaou El Bahri', 'بودواو البحري'),
  (35, 'Boumerdes', 'بومرداس'),
  (35, 'Bouzegza Keddara', 'بوزقزة قدارة'),
  (35, 'Chabet El Ameur', 'شعبة العامر'),
  (35, 'Corso', 'قورصو'),
  (35, 'Dellys', 'دلس'),
  (35, 'Djinet', 'جنات'),
  (35, 'El Kharrouba', 'الخروبة'),
  (35, 'Hammedi', 'حمادي'),
  (35, 'Isser', 'يسر'),
  (35, 'Khemis El Khechna', 'خميس الخشنة'),
  (35, 'Larbatache', 'الاربعطاش'),
  (35, 'Leghata', 'لقاطة'),
  (35, 'Naciria', 'الناصرية'),
  (35, 'Ouled Aissa', 'أولاد عيسى'),
  (35, 'Ouled Hedadj', 'أولاد هداج'),
  (35, 'Ouled Moussa', 'أولاد موسى'),
  (35, 'Si Mustapha', 'سي مصطفى'),
  (35, 'Sidi Daoud', 'سيدي داود'),
  (35, 'Souk El Had', 'سوق الحد'),
  (35, 'Taourga', 'تاورقة'),
  (35, 'Thenia', 'الثنية'),
  (35, 'Tidjelabine', 'تيجلابين'),
  (35, 'Timezrit', 'تيمزريت'),
  (35, 'Zemmouri', 'زموري'),
  (36, 'Ain El Assel', 'عين العسل'),
  (36, 'Ain Kerma', 'عين الكرمة'),
  (36, 'Asfour', 'عصفور'),
  (36, 'Ben M Hidi', 'بن مهيدي'),
  (36, 'Berrihane', 'بريحان'),
  (36, 'Besbes', 'البسباس'),
  (36, 'Bougous', 'بوقوس'),
  (36, 'Bouhadjar', 'بوحجار'),
  (36, 'Bouteldja', 'بوثلجة'),
  (36, 'Chebaita Mokhtar', 'شبيطة مختار'),
  (36, 'Chefia', 'الشافية'),
  (36, 'Chihani', 'شحاني'),
  (36, 'Drean', 'الذرعـان'),
  (36, 'Echatt', 'الشط'),
  (36, 'El Aioun', 'العيون'),
  (36, 'El Kala', 'القالة'),
  (36, 'El Tarf', 'الطارف'),
  (36, 'Hammam Beni Salah', 'حمام بني صالح'),
  (36, 'Lac Des Oiseaux', 'بحيرة الطيور'),
  (36, 'Oued Zitoun', 'وادي الزيتون'),
  (36, 'Raml Souk', 'رمل السوق'),
  (36, 'Souarekh', 'السوارخ'),
  (36, 'Zerizer', 'زريزر'),
  (36, 'Zitouna', 'الزيتونة'),
  (37, 'Oum El Assel', 'أم العسل'),
  (37, 'Tindouf', 'تندوف'),
  (38, 'Ammari', 'عماري'),
  (38, 'Beni Chaib', 'بني شعيب'),
  (38, 'Beni Lahcene', 'بني لحسن'),
  (38, 'Bordj Bounaama', 'برج بونعامة'),
  (38, 'Bordj El Emir Abdelkader', 'برج الأمير عبد القادر'),
  (38, 'Boucaid', 'بوقائد'),
  (38, 'Khemisti', 'خميستي'),
  (38, 'Larbaa', 'الأربعاء'),
  (38, 'Lardjem', 'لرجام'),
  (38, 'Layoune', 'العيون'),
  (38, 'Lazharia', 'الأزهرية'),
  (38, 'Maacem', 'المعاصم'),
  (38, 'Melaab', 'الملعب'),
  (38, 'Ouled Bessam', 'أولاد بسام'),
  (38, 'Sidi Abed', 'سيدي عابد'),
  (38, 'Sidi Boutouchent', 'سيدي بوتوشنت'),
  (38, 'Sidi Lantri', 'سيدي العنتري'),
  (38, 'Sidi Slimane', 'سيدي سليمان'),
  (38, 'Tamellahet', 'تملاحت'),
  (38, 'Theniet El Had', 'ثنية الاحد'),
  (38, 'Tissemsilt', 'تيسمسيلت'),
  (38, 'Youssoufia', 'اليوسفية'),
  (39, 'Bayadha', 'البياضة'),
  (39, 'Ben Guecha', 'بن  قشة'),
  (39, 'Debila', 'الدبيلة'),
  (39, 'Douar El Maa', 'دوار الماء'),
  (39, 'El Ogla', 'العقلة'),
  (39, 'El-Oued', 'الوادي'),
  (39, 'Guemar', 'قمار'),
  (39, 'Hamraia', 'الحمراية'),
  (39, 'Hassani Abdelkrim', 'حساني عبد الكريم'),
  (39, 'Hassi Khalifa', 'حاسي خليفة'),
  (39, 'Kouinine', 'كوينين'),
  (39, 'Magrane', 'المقرن'),
  (39, 'Mih Ouansa', 'اميه وانسة'),
  (39, 'Nakhla', 'النخلة'),
  (39, 'Oued El Alenda', 'وادي العلندة'),
  (39, 'Ourmes', 'ورماس'),
  (39, 'Reguiba', 'الرقيبة'),
  (39, 'Robbah', 'الرباح'),
  (39, 'Sidi Aoun', 'سيدي عون'),
  (39, 'Taghzout', 'تغزوت'),
  (39, 'Taleb Larbi', 'الطالب العربي'),
  (39, 'Trifaoui', 'الطريفاوي'),
  (40, 'Ain Touila', 'عين الطويلة'),
  (40, 'Babar', 'بابار'),
  (40, 'Baghai', 'بغاي'),
  (40, 'Bouhmama', 'بوحمامة'),
  (40, 'Chechar', 'ششار'),
  (40, 'Chelia', 'شلية'),
  (40, 'Djellal', 'جلال'),
  (40, 'El Hamma', 'الحامة'),
  (40, 'El Mahmal', 'المحمل'),
  (40, 'El Oueldja', 'الولجة'),
  (40, 'Ensigha', 'انسيغة'),
  (40, 'Kais', 'قايس'),
  (40, 'Khenchela', 'خنشلة'),
  (40, 'Khirane', 'خيران'),
  (40, 'M''sara', 'مصارة'),
  (40, 'M''toussa', 'متوسة'),
  (40, 'Ouled Rechache', 'أولاد رشاش'),
  (40, 'Remila', 'الرميلة'),
  (40, 'Tamza', 'طامزة'),
  (40, 'Taouzianat', 'تاوزيانت'),
  (40, 'Yabous', 'يابوس'),
  (41, 'Ain Soltane', 'عين سلطان'),
  (41, 'Ain Zana', 'عين الزانة'),
  (41, 'Bir Bouhouche', 'بئر بوحوش'),
  (41, 'Drea', 'الدريعة'),
  (41, 'Haddada', 'الحدادة'),
  (41, 'Hanencha', 'الحنانشة'),
  (41, 'Khedara', 'الخضارة'),
  (41, 'Khemissa', 'خميسة'),
  (41, 'M''daourouche', 'مداوروش'),
  (41, 'Machroha', 'المشروحة'),
  (41, 'Merahna', 'المراهنة'),
  (41, 'Oued Kebrit', 'وادي الكبريت'),
  (41, 'Ouillen', 'ويلان'),
  (41, 'Ouled Driss', 'أولاد إدريس'),
  (41, 'Ouled Moumen', 'أولاد مومن'),
  (41, 'Oum El Adhaim', 'أم العظايم'),
  (41, 'Ragouba', 'الراقوبة'),
  (41, 'Safel El Ouiden', 'سافل الويدان'),
  (41, 'Sedrata', 'سدراتة'),
  (41, 'Sidi Fredj', 'سيدي فرج'),
  (41, 'Souk Ahras', 'سوق أهراس'),
  (41, 'Taoura', 'تاورة'),
  (41, 'Terraguelt', 'ترقالت'),
  (41, 'Tiffech', 'تيفاش'),
  (41, 'Zaarouria', 'الزعرورية'),
  (41, 'Zouabi', 'الزوابي'),
  (42, 'Aghbal', 'أغبال'),
  (42, 'Ahmer El Ain', 'أحمر العين'),
  (42, 'Ain Tagourait', 'عين تاقورايت'),
  (42, 'Attatba', 'الحطاطبة'),
  (42, 'Beni Mileuk', 'بني ميلك'),
  (42, 'Bou Haroun', 'بوهارون'),
  (42, 'Bou Ismail', 'بواسماعيل'),
  (42, 'Bourkika', 'بورقيقة'),
  (42, 'Chaiba', 'الشعيبة'),
  (42, 'Cherchell', 'شرشال'),
  (42, 'Damous', 'الداموس'),
  (42, 'Douaouda', 'دواودة'),
  (42, 'Fouka', 'فوكة'),
  (42, 'Gouraya', 'قوراية'),
  (42, 'Hadjout', 'حجوط'),
  (42, 'Hadjret Ennous', 'حجرة النص'),
  (42, 'Khemisti', 'خميستي'),
  (42, 'Kolea', 'القليعة'),
  (42, 'Larhat', 'الأرهاط'),
  (42, 'Menaceur', 'مناصر'),
  (42, 'Merad', 'مراد'),
  (42, 'Messelmoun', 'مسلمون'),
  (42, 'Nador', 'الناظور'),
  (42, 'Sidi Ghiles', 'سيدي غيلاس'),
  (42, 'Sidi Rached', 'سيدي راشد'),
  (42, 'Sidi Semiane', 'سيدي سميان'),
  (42, 'Sidi-Amar', 'سيدي عامر'),
  (42, 'Tipaza', 'تيبازة'),
  (43, 'Ahmed Rachedi', 'أحمد راشدي'),
  (43, 'Ain Beida Harriche', 'عين البيضاء أحريش'),
  (43, 'Ain Mellouk', 'عين الملوك'),
  (43, 'Ain Tine', 'عين التين'),
  (43, 'Amira Arres', 'اعميرة اراس'),
  (43, 'Benyahia Abderrahmane', 'بن يحي عبد الرحمن'),
  (43, 'Bouhatem', 'بوحاتم'),
  (43, 'Chelghoum Laid', 'شلغوم العيد'),
  (43, 'Chigara', 'الشيقارة'),
  (43, 'Derrahi Bousselah', 'دراحي بوصلاح'),
  (43, 'El Ayadi Barbes', 'العياضي برباس'),
  (43, 'El Mechira', 'مشيرة'),
  (43, 'Ferdjioua', 'فرجيوة'),
  (43, 'Grarem Gouga', 'القرارم قوقة'),
  (43, 'Hamala', 'حمالة'),
  (43, 'Mila', 'ميلة'),
  (43, 'Minar Zarza', 'مينار زارزة'),
  (43, 'Oued Athmenia', 'وادي العثمانية'),
  (43, 'Oued Endja', 'وادي النجاء'),
  (43, 'Oued Seguen', 'وادي سقان'),
  (43, 'Ouled Khalouf', 'أولاد اخلوف'),
  (43, 'Rouached', 'الرواشد'),
  (43, 'Sidi Khelifa', 'سيدي خليفة'),
  (43, 'Sidi Merouane', 'سيدي مروان'),
  (43, 'Tadjenanet', 'تاجنانت'),
  (43, 'Tassadane Haddada', 'تسدان حدادة'),
  (43, 'Tassala Lematai', 'تسالة لمطاعي'),
  (43, 'Teleghma', 'التلاغمة'),
  (43, 'Terrai Bainen', 'ترعي باينان'),
  (43, 'Tiberguent', 'تيبرقنت'),
  (43, 'Yahia Beniguecha', 'يحي بني قشة'),
  (43, 'Zeghaia', 'زغاية'),
  (44, 'Ain-Benian', 'عين البنيان'),
  (44, 'Ain-Bouyahia', 'عين بويحيى'),
  (44, 'Ain-Defla', 'عين الدفلى'),
  (44, 'Ain-Lechiakh', 'عين الاشياخ'),
  (44, 'Ain-Soltane', 'عين السلطان'),
  (44, 'Ain-Torki', 'عين التركي'),
  (44, 'Arib', 'عريب'),
  (44, 'Bathia', 'بطحية'),
  (44, 'Belaas', 'بلعاص'),
  (44, 'Ben Allal', 'بن علال'),
  (44, 'Bir-Ould-Khelifa', 'بئر ولد خليفة'),
  (44, 'Birbouche', 'بربوش'),
  (44, 'Bordj-Emir-Khaled', 'برج الأمير خالد'),
  (44, 'Boumedfaa', 'بومدفع'),
  (44, 'Bourached', 'بوراشد'),
  (44, 'Djelida', 'جليدة'),
  (44, 'Djemaa Ouled Cheikh', 'جمعة أولاد الشيخ'),
  (44, 'Djendel', 'جندل'),
  (44, 'El-Abadia', 'العبادية'),
  (44, 'El-Amra', 'العامرة'),
  (44, 'El-Attaf', 'العطاف'),
  (44, 'El-Maine', 'الماين'),
  (44, 'Hammam-Righa', 'حمام ريغة'),
  (44, 'Hassania', 'الحسانية'),
  (44, 'Hoceinia', 'الحسينية'),
  (44, 'Khemis-Miliana', 'خميس مليانة'),
  (44, 'Mekhatria', 'المخاطرية'),
  (44, 'Miliana', 'مليانة'),
  (44, 'Oued Chorfa', 'وادي الشرفاء'),
  (44, 'Oued Djemaa', 'واد الجمعة'),
  (44, 'Rouina', 'الروينة'),
  (44, 'Sidi-Lakhdar', 'سيدي الأخضر'),
  (44, 'Tacheta Zegagha', 'تاشتة زقاغة'),
  (44, 'Tarik-Ibn-Ziad', 'طارق بن زياد'),
  (44, 'Tiberkanine', 'تبركانين'),
  (44, 'Zeddine', 'زدين'),
  (45, 'Ain Ben Khelil', 'عين بن خليل'),
  (45, 'Ain Sefra', 'عين الصفراء'),
  (45, 'Asla', 'عسلة'),
  (45, 'Djenienne Bourezg', 'جنين بورزق'),
  (45, 'El Biodh', 'البيوض'),
  (45, 'Kasdir', 'القصدير'),
  (45, 'Makmen Ben Amar', 'مكمن بن عمار'),
  (45, 'Mecheria', 'المشرية'),
  (45, 'Moghrar', 'مغرار'),
  (45, 'Naama', 'النعامة'),
  (45, 'Sfissifa', 'سفيسيفة'),
  (45, 'Tiout', 'تيوت'),
  (46, 'Aghlal', 'أغلال'),
  (46, 'Ain El Arbaa', 'عين الأربعاء'),
  (46, 'Ain Kihal', 'عين الكيحل'),
  (46, 'Ain Temouchent', 'عين تموشنت'),
  (46, 'Ain Tolba', 'عين الطلبة'),
  (46, 'Aoubellil', 'عقب الليل'),
  (46, 'Beni Saf', 'بني صاف'),
  (46, 'Bouzedjar', 'بوزجار'),
  (46, 'Chaabat El Ham', 'شعبة اللحم'),
  (46, 'Chentouf', 'شنتوف'),
  (46, 'El Amria', 'العامرية'),
  (46, 'El Maleh', 'المالح'),
  (46, 'El Messaid', 'المساعيد'),
  (46, 'Emir Abdelkader', 'الأمير عبد القادر'),
  (46, 'Hammam Bou Hadjar', 'حمام بوحجر'),
  (46, 'Hassasna', 'الحساسنة'),
  (46, 'Hassi El Ghella', 'حاسي الغلة'),
  (46, 'Oued Berkeche', 'وادي برقش'),
  (46, 'Oued Sebbah', 'وادي الصباح'),
  (46, 'Ouled Boudjemaa', 'أولاد بوجمعة'),
  (46, 'Ouled Kihal', 'أولاد الكيحل'),
  (46, 'Oulhaca El Gheraba', 'ولهاصة الغرابة'),
  (46, 'Sidi Ben Adda', 'سيدي بن عدة'),
  (46, 'Sidi Boumediene', 'سيدي بومدين'),
  (46, 'Sidi Ouriache', 'سيدي ورياش'),
  (46, 'Sidi Safi', 'سيدي صافي'),
  (46, 'Tamzoura', 'تامزورة'),
  (46, 'Terga', 'تارقة'),
  (47, 'Berriane', 'بريان'),
  (47, 'Bounoura', 'بونورة'),
  (47, 'Dhayet Bendhahoua', 'ضاية بن ضحوة'),
  (47, 'El Atteuf', 'العطف'),
  (47, 'El Guerrara', 'القرارة'),
  (47, 'Ghardaia', 'غرداية'),
  (47, 'Mansoura', 'المنصورة'),
  (47, 'Metlili', 'متليلي'),
  (47, 'Sebseb', 'سبسب'),
  (47, 'Zelfana', 'زلفانة'),
  (48, 'Ain Rahma', 'عين الرحمة'),
  (48, 'Ain-Tarek', 'عين طارق'),
  (48, 'Ammi Moussa', 'عمي موسى'),
  (48, 'Belaassel Bouzagza', 'بلعسل بوزقزة'),
  (48, 'Bendaoud', 'بن داود'),
  (48, 'Beni Dergoun', 'بني درقن'),
  (48, 'Beni Zentis', 'بني زنطيس'),
  (48, 'Dar Ben Abdelah', 'دار بن عبد الله'),
  (48, 'Djidiouia', 'جديوية'),
  (48, 'El H''madna', 'الحمادنة'),
  (48, 'El Hassi', 'الحاسي'),
  (48, 'El Ouldja', 'الولجة'),
  (48, 'El-Guettar', 'القطار'),
  (48, 'El-Matmar', 'المطمر'),
  (48, 'Had Echkalla', 'حد الشكالة'),
  (48, 'Hamri', 'حمري'),
  (48, 'Kalaa', 'القلعة'),
  (48, 'Lahlef', 'لحلاف'),
  (48, 'Mazouna', 'مازونة'),
  (48, 'Mediouna', 'مديونة'),
  (48, 'Mendes', 'منداس'),
  (48, 'Merdja Sidi Abed', 'مرجة سيدي عابد'),
  (48, 'Ouarizane', 'واريزان'),
  (48, 'Oued El Djemaa', 'وادي الجمعة'),
  (48, 'Oued Essalem', 'وادي السلام'),
  (48, 'Oued-Rhiou', 'وادي رهيو'),
  (48, 'Ouled Aiche', 'أولاد يعيش'),
  (48, 'Ouled Sidi Mihoub', 'أولاد سيدي الميهوب'),
  (48, 'Ramka', 'الرمكة'),
  (48, 'Relizane', 'غليزان'),
  (48, 'Sidi Khettab', 'سيدي  خطاب'),
  (48, 'Sidi Lazreg', 'سيدي لزرق'),
  (48, 'Sidi M''hamed Benali', 'سيدي أمحمد بن علي'),
  (48, 'Sidi M''hamed Benaouda', 'سيدي امحمد بن عودة'),
  (48, 'Sidi Saada', 'سيدي سعادة'),
  (48, 'Souk El Had', 'سوق الحد'),
  (48, 'Yellel', 'يلل'),
  (48, 'Zemmoura', 'زمورة'),
  (49, 'Aougrout', 'أوقروت'),
  (49, 'Charouine', 'شروين'),
  (49, 'Deldoul', 'دلدول'),
  (49, 'Ksar Kaddour', 'قصر قدور'),
  (49, 'Metarfa', 'المطارفة'),
  (49, 'Ouled Aissa', 'أولاد عيسى'),
  (49, 'Ouled Said', 'أولاد السعيد'),
  (49, 'Talmine', 'طالمين'),
  (49, 'Timimoun', 'تيميمون'),
  (49, 'Tinerkouk', 'تنركوك'),
  (50, 'Bordj Badji Mokhtar', 'برج باجي مختار'),
  (50, 'Timiaouine', 'تيمياوين'),
  (51, 'Besbes', 'بسباس'),
  (51, 'Chaiba', 'الشعيبة'),
  (51, 'Doucen', 'الدوسن'),
  (51, 'Ouled Djellal', 'أولاد جلال'),
  (51, 'Ras El Miad', 'رأس الميعاد'),
  (51, 'Sidi Khaled', 'سيدي  خالد'),
  (52, 'Beni-Abbes', 'بني عباس'),
  (52, 'Beni-Ikhlef', 'بن يخلف'),
  (52, 'El Ouata', 'الواتة'),
  (52, 'Igli', 'إقلي'),
  (52, 'Kerzaz', 'كرزاز'),
  (52, 'Ksabi', 'القصابي'),
  (52, 'Ouled-Khodeir', 'أولاد خضير'),
  (52, 'Tabelbala', 'تبلبالة'),
  (52, 'Tamtert', 'تامترت'),
  (52, 'Timoudi', 'تيمودي'),
  (53, 'Ain Salah', 'عين صالح'),
  (53, 'Foggaret Ezzoua', 'فقارة الزوى'),
  (53, 'Inghar', 'إينغر'),
  (54, 'Ain Guezzam', 'عين قزام'),
  (54, 'Tin Zouatine', 'تين زواتين'),
  (55, 'Benaceur', 'بن ناصر'),
  (55, 'Blidet Amor', 'بلدة اعمر'),
  (55, 'El Alia', 'العالية'),
  (55, 'El-Hadjira', 'الحجيرة'),
  (55, 'M''naguer', 'المنقر'),
  (55, 'Megarine', 'المقارين'),
  (55, 'Nezla', 'النزلة'),
  (55, 'Sidi Slimane', 'سيدي سليمان'),
  (55, 'Taibet', 'الطيبات'),
  (55, 'Tebesbest', 'تبسبست'),
  (55, 'Temacine', 'تماسين'),
  (55, 'Touggourt', 'تقرت'),
  (55, 'Zaouia El Abidia', 'الزاوية العابدية'),
  (56, 'Bordj El Haouass', 'برج الحواس'),
  (56, 'Djanet', 'جانت'),
  (57, 'Djamaa', 'جامعة'),
  (57, 'El-M''ghaier', 'المغير'),
  (57, 'M''rara', 'المرارة'),
  (57, 'Oum Touyour', 'أم الطيور'),
  (57, 'Sidi Amrane', 'سيدي عمران'),
  (57, 'Sidi Khelil', 'سيدي خليل'),
  (57, 'Still', 'سطيل'),
  (57, 'Tenedla', 'تندلة'),
  (58, 'El Meniaa', 'المنيعة'),
  (58, 'Hassi Fehal', 'حاسي الفحل'),
  (58, 'Hassi Gara', 'حاسي القارة')
on conflict (wilaya_code, name) do update set name_ar = excluded.name_ar;
