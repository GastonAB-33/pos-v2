-- ==============================================================================
-- 042_purchase_orders_schema.sql
-- Modulo Compras • Pedidos a Proveedores (Pre-compra / Reposición)
-- Permite guardar pedidos armados por proveedor y luego recibirlos comparando
-- lo pedido vs lo recibido antes de cargarlos al carrito de compra.
-- ==============================================================================

begin;

create table if not exists public.purchase_orders (
  id text primary key default gen_random_uuid()::text,
  tenant_id text not null references public.tenants(id) on delete cascade,
  supplier_id text not null references public.suppliers(id) on delete cascade,
  supplier_name_snapshot text not null,
  order_number text not null,
  status text not null default 'pending' check (status in ('pending', 'received', 'cancelled')),
  items jsonb not null default '[]'::jsonb,
  notes text,
  received_purchase_id text references public.purchases(id) on delete set null,
  created_by text references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists purchase_orders_tenant_status_idx
  on public.purchase_orders(tenant_id, status, created_at desc);

alter table public.purchase_orders enable row level security;

drop policy if exists purchase_orders_select_own_tenant on public.purchase_orders;
create policy purchase_orders_select_own_tenant on public.purchase_orders
  for select to authenticated using (public.belongs_to_current_tenant(tenant_id));

drop policy if exists purchase_orders_insert_own_tenant on public.purchase_orders;
create policy purchase_orders_insert_own_tenant on public.purchase_orders
  for insert to authenticated with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists purchase_orders_update_own_tenant on public.purchase_orders;
create policy purchase_orders_update_own_tenant on public.purchase_orders
  for update to authenticated
  using (public.belongs_to_current_tenant(tenant_id))
  with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists purchase_orders_delete_own_tenant on public.purchase_orders;
create policy purchase_orders_delete_own_tenant on public.purchase_orders
  for delete to authenticated using (public.belongs_to_current_tenant(tenant_id));

drop policy if exists purchase_orders_service_all on public.purchase_orders;
create policy purchase_orders_service_all on public.purchase_orders
  for all to service_role using (true) with check (true);

grant select, insert, update, delete on public.purchase_orders to authenticated;
grant all on public.purchase_orders to service_role;

commit;
