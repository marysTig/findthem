-- AGENT FOX — Affiliate marketing : commande panier
-- À exécuter une fois dans Supabase → SQL Editor, APRÈS affiliate.sql.
-- Réexécutable sans risque.

-- Un panier regroupe plusieurs produits dans une seule commande. La colonne
-- items garde le détail des lignes ; les commandes à un seul produit la
-- laissent vide (null).
alter table public.affiliate_orders add column if not exists items jsonb;

create or replace function public.affiliate_create_cart_order(
  p_items          jsonb,
  p_customer_name  text,
  p_customer_phone text,
  p_wilaya_code    integer,
  p_commune_id     bigint,
  p_delivery_type  text,
  p_address        text default null,
  p_note           text default null,
  p_idempotency    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user      uuid := auth.uid();
  v_rate      public.delivery_rates;
  v_order     public.affiliate_orders;
  v_phone     text;
  v_name      text;
  v_address   text;
  v_note      text;
  v_fee       numeric;
  v_key       text := nullif(btrim(coalesce(p_idempotency, '')), '');
  v_item      jsonb;
  v_product   public.affiliate_products;
  v_qty       integer;
  v_sell      numeric;
  v_first     public.affiliate_products;
  v_count     integer := 0;
  v_units     integer := 0;
  v_base_sum  numeric := 0;
  v_sell_sum  numeric := 0;
  v_lines     jsonb := '[]'::jsonb;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'NOTHING_SELECTED';
  end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'TOO_MANY_ROWS'; end if;

  v_name := left(btrim(coalesce(p_customer_name, '')), 120);
  if v_name = '' then raise exception 'CUSTOMER_NAME_REQUIRED'; end if;

  v_phone := public.affiliate_norm_phone(p_customer_phone);
  if v_phone is null then raise exception 'INVALID_PHONE'; end if;

  v_address := nullif(left(btrim(coalesce(p_address, '')), 400), '');
  v_note := nullif(left(btrim(coalesce(p_note, '')), 1000), '');

  if p_delivery_type is null or p_delivery_type not in ('office', 'home') then
    raise exception 'INVALID_DELIVERY_TYPE';
  end if;
  if p_delivery_type = 'home' and v_address is null then
    raise exception 'ADDRESS_REQUIRED';
  end if;

  -- Anti-doublon : le même envoi renvoie la commande déjà créée.
  if v_key is not null then
    select * into v_order from public.affiliate_orders
     where affiliate_id = v_user and idempotency_key = v_key;
    if found then return to_jsonb(v_order); end if;
  end if;

  if (select count(*) from public.affiliate_orders
       where affiliate_id = v_user and created_at > now() - interval '24 hours') >= 50 then
    raise exception 'ORDER_QUOTA_EXCEEDED';
  end if;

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

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    if v_qty < 1 or v_qty > 999 then raise exception 'INVALID_QUANTITY'; end if;

    select * into v_product from public.affiliate_products where id = (v_item->>'productId')::bigint;
    if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
    if not v_product.is_active then raise exception 'PRODUCT_INACTIVE'; end if;

    v_sell := (v_item->>'sellPrice')::numeric;
    if v_sell is null or v_sell < v_product.base_price then raise exception 'SELL_PRICE_TOO_LOW'; end if;
    v_sell := round(v_sell, 2);

    v_units := v_units + v_qty;
    if v_units > 999 then raise exception 'INVALID_QUANTITY'; end if;

    v_base_sum := v_base_sum + v_product.base_price * v_qty;
    v_sell_sum := v_sell_sum + v_sell * v_qty;
    if v_first.id is null then v_first := v_product; end if;
    v_count := v_count + 1;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'productId', v_product.id,
      'name', v_product.name,
      'quantity', v_qty,
      'basePrice', v_product.base_price,
      'sellPrice', v_sell
    ));
  end loop;

  insert into public.affiliate_orders (
    affiliate_id, product_id, product_name, quantity, base_price, sell_price,
    delivery_type, delivery_fee, total, commission,
    customer_name, customer_phone, wilaya_code, commune_id, address, note,
    status, idempotency_key, items
  ) values (
    v_user, v_first.id,
    case when v_count > 1 then left(v_first.name, 100) || ' + ' || (v_count - 1) || ' autre(s)' else v_first.name end,
    v_units, round(v_base_sum, 2), round(v_sell_sum, 2),
    p_delivery_type, v_fee,
    round(v_sell_sum + v_fee, 2),
    round(v_sell_sum - v_base_sum, 2),
    v_name, v_phone, p_wilaya_code, p_commune_id, v_address, v_note,
    'new', v_key, v_lines
  )
  on conflict (affiliate_id, idempotency_key) do nothing
  returning * into v_order;

  if v_order.id is null then
    select * into v_order from public.affiliate_orders
     where affiliate_id = v_user and idempotency_key = v_key;
    return to_jsonb(v_order);
  end if;

  insert into public.affiliate_order_events (order_id, status, changed_by, note)
  values (v_order.id, 'new', v_user, 'Créée (panier)');

  return to_jsonb(v_order);
end;
$$;

grant execute on function public.affiliate_create_cart_order(jsonb, text, text, integer, bigint, text, text, text, text)
  to authenticated;
