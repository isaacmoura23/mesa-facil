-- =============================================================================
-- DB-7 / 0142 — Impressão automática dos pedidos do cardápio digital (site).
--
--   restaurant_settings.auto_print_web_orders   liga/desliga (padrão: desligado)
--   public.auto_print_claims                     1 linha por pedido já "reservado" para impressão automática
--   public.claim_auto_print(p_order)             authenticated; true só para quem reserva primeiro
--
-- Por que a reserva: com a tela de Pedidos aberta em mais de um computador, todos recebem o pedido
-- novo ao vivo. Só quem conseguir inserir a linha em auto_print_claims imprime; os outros recebem false.
-- Recarregar a página também não reimprime (a linha já existe).
--
-- Só pedidos PUBLIC_WEB entram (pedido de balcão/mesa nunca imprime sozinho), e só se o restaurante
-- ligou a opção. A reserva exige print.request (mesma permissão do botão Imprimir).
-- =============================================================================

alter table public.restaurant_settings
  add column if not exists auto_print_web_orders boolean not null default false;

create table if not exists public.auto_print_claims (
  order_id      uuid primary key references public.orders (id) on delete cascade,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  claimed_by    uuid references auth.users (id) on delete set null,
  claimed_at    timestamptz not null default now()
);

alter table public.auto_print_claims enable row level security;
-- sem policies: a tabela só é tocada pela função security definer abaixo.
revoke all on table public.auto_print_claims from public, anon, authenticated;

create or replace function public.claim_auto_print(p_order uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_o   record;
  v_on  boolean;
  v_n   integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: faça login para continuar' using errcode = '28000';
  end if;

  select o.restaurant_id, o.source into v_o from public.orders o where o.id = p_order;
  if not found or not public.has_permission(v_o.restaurant_id, 'orders.view') then
    raise exception 'ORDER_NOT_FOUND: pedido não encontrado' using errcode = 'P0002';
  end if;
  if not public.has_permission(v_o.restaurant_id, 'print.request') then
    raise exception 'FORBIDDEN: requer permissão print.request' using errcode = '42501';
  end if;

  select s.auto_print_web_orders into v_on
  from public.restaurant_settings s where s.restaurant_id = v_o.restaurant_id;
  if not coalesce(v_on, false) or v_o.source <> 'PUBLIC_WEB' then
    return false;
  end if;

  insert into public.auto_print_claims (order_id, restaurant_id, claimed_by)
  values (p_order, v_o.restaurant_id, v_uid)
  on conflict (order_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n = 1;
end;
$$;

revoke all on function public.claim_auto_print(uuid) from public, anon, authenticated;
grant execute on function public.claim_auto_print(uuid) to authenticated;
