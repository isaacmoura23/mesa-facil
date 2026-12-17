-- =============================================================================
-- DB-6 / 0141 — Cliente cancela o próprio pedido (cardápio digital) e ajuste
-- de permissão de cancelamento no painel operacional.
--
--   public.cancel_public_order(p_slug, p_public_code, p_reason)   anon + authenticated
--
-- cancel_public_order: só cancela enquanto o pedido ainda está em RECEIVED
--   (o restaurante ainda não aceitou). Depois disso o cliente precisa falar
--   com a loja (WhatsApp) — o preparo pode já ter começado. Mesmo formato de
--   erro-por-código do restante da API pública:
--     not_found   pedido inexistente (ou restaurante inativo, ou código mal formado)
--     too_late    pedido já não está mais em RECEIVED (não pode mais cancelar sozinho)
--
-- Permissões: hoje só "manager" tem orders.cancel, o que deixa o Caixa (quem
--   de fato atende o balcão no dia a dia) sem o botão "Cancelar pedido" no
--   painel. Alinha com o restante da matriz do Caixa (que já tem
--   orders.accept/reject/update_status). NÃO inclui "owner": orders.cancel é
--   operacional, e o próprio banco proíbe conceder permissão operacional ao
--   papel owner (trigger role_permissions_guard + has_permission em
--   0004_permissions_catalog.sql) — separação de papéis deliberada.
-- =============================================================================

insert into public.role_permissions (role, permission_key)
select 'cashier', 'orders.cancel'
where not exists (
  select 1 from public.role_permissions rp where rp.role = 'cashier' and rp.permission_key = 'orders.cancel'
);

-- ---------------------------------------------------------------------------
create or replace function public.cancel_public_order(
  p_slug        text,
  p_public_code text,
  p_reason      text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code   text := translate(upper(btrim(coalesce(p_public_code, ''))), 'OIL', '011');  -- Crockford: O->0, I/L->1
  v_rest   record;
  v_o      record;
  v_reason text := left(coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Cancelado pelo cliente'), 500);
begin
  if v_code !~ '^[0-9A-Z]{8,32}$' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select r.id into v_rest
  from public.restaurants r
  where r.slug = lower(btrim(coalesce(p_slug, ''))) and r.status = 'active';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- Trava a linha: evita corrida com o restaurante aceitando ao mesmo tempo.
  select o.* into v_o
  from public.orders o
  where o.restaurant_id = v_rest.id and o.public_code = v_code
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_o.status <> 'RECEIVED' then
    return jsonb_build_object('ok', false, 'error', 'too_late');
  end if;

  update public.orders
     set status = 'CANCELLED', status_reason = v_reason
   where id = v_o.id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.cancel_public_order(text, text, text) from public, anon, authenticated;
grant execute on function public.cancel_public_order(text, text, text) to anon, authenticated, service_role;
