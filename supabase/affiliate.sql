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
  v_created_at timestamptz;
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

    -- La date du fichier n'est reprise qu'à la création : un réimport ne
    -- réécrit pas la date d'origine.
    v_created_at := now();
    if coalesce(v_row->>'created_at', '') ~ '^\d{4}-\d{2}-\d{2}' then
      begin
        v_created_at := (v_row->>'created_at')::timestamptz;
      exception when others then
        v_created_at := now();
      end;
    end if;

    v_images := case when jsonb_typeof(v_row->'images') = 'array' then v_row->'images' else '[]'::jsonb end;
    v_image := nullif(btrim(coalesce(v_row->>'image', '')), '');
    if v_image is null and v_images <> '[]'::jsonb then v_image := v_images->>0; end if;

    select exists (select 1 from public.affiliate_products where sawa9ly_id = v_id) into v_existed;

    insert into public.affiliate_products (
      sawa9ly_id, name, description, image, images, category, subcategory,
      base_price, is_active, created_at, updated_at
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
      v_created_at,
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
