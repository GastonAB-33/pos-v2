-- ==============================================================================
-- 042_production_inventory_and_ml.sql
-- Módulo Producción:
-- 1. Soporte de unidades líquidas (ml / l) y contenido por envase (unit_content) en recetas.
-- 2. Inventario interno de Producción (production_stock) separado del Stock General de Ventas.
-- 3. Historial de movimientos internos de Producción (production_stock_movements).
-- ==============================================================================

begin;

-- 1. Actualizar constraints de unidades en recipes y recipe_items
alter table public.recipes
  drop constraint if exists recipes_yield_unit_check;

alter table public.recipes
  add constraint recipes_yield_unit_check
  check (yield_unit in ('unit', 'kg', 'l'));

alter table public.recipe_items
  drop constraint if exists recipe_items_input_unit_check;

alter table public.recipe_items
  add constraint recipe_items_input_unit_check
  check (input_unit in ('unit', 'kg', 'g', 'l', 'ml'));

alter table public.recipe_items
  add column if not exists unit_content numeric(14,3);

-- 2. Tabla: public.production_stock (Inventario Interno de Producción)
create table if not exists public.production_stock (
  id text primary key default gen_random_uuid()::text,
  tenant_id text not null references public.tenants(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  quantity numeric(14,4) not null default 0 check (quantity >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, product_id)
);

create index if not exists production_stock_tenant_idx
  on public.production_stock(tenant_id);

-- 3. Tabla: public.production_stock_movements (Auditoría de Stock de Producción)
create table if not exists public.production_stock_movements (
  id text primary key default gen_random_uuid()::text,
  tenant_id text not null references public.tenants(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  movement_type text not null check (movement_type in ('transfer_in', 'transfer_out', 'consume', 'reversal', 'adjustment')),
  quantity numeric(14,4) not null,
  reference_id text,
  notes text,
  created_by text references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists production_stock_movements_tenant_created_idx
  on public.production_stock_movements(tenant_id, created_at desc);

-- 4. RLS & Permisos Multi-Tenant
alter table public.production_stock enable row level security;
alter table public.production_stock_movements enable row level security;

-- production_stock
drop policy if exists production_stock_select_own_tenant on public.production_stock;
create policy production_stock_select_own_tenant on public.production_stock
  for select to authenticated using (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_insert_own_tenant on public.production_stock;
create policy production_stock_insert_own_tenant on public.production_stock
  for insert to authenticated with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_update_own_tenant on public.production_stock;
create policy production_stock_update_own_tenant on public.production_stock
  for update to authenticated
  using (public.belongs_to_current_tenant(tenant_id))
  with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_delete_own_tenant on public.production_stock;
create policy production_stock_delete_own_tenant on public.production_stock
  for delete to authenticated using (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_service_all on public.production_stock;
create policy production_stock_service_all on public.production_stock
  for all to service_role using (true) with check (true);

-- production_stock_movements
drop policy if exists production_stock_movements_select_own_tenant on public.production_stock_movements;
create policy production_stock_movements_select_own_tenant on public.production_stock_movements
  for select to authenticated using (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_movements_insert_own_tenant on public.production_stock_movements;
create policy production_stock_movements_insert_own_tenant on public.production_stock_movements
  for insert to authenticated with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_movements_update_own_tenant on public.production_stock_movements;
create policy production_stock_movements_update_own_tenant on public.production_stock_movements
  for update to authenticated
  using (public.belongs_to_current_tenant(tenant_id))
  with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_movements_delete_own_tenant on public.production_stock_movements;
create policy production_stock_movements_delete_own_tenant on public.production_stock_movements
  for delete to authenticated using (public.belongs_to_current_tenant(tenant_id));

drop policy if exists production_stock_movements_service_all on public.production_stock_movements;
create policy production_stock_movements_service_all on public.production_stock_movements
  for all to service_role using (true) with check (true);

grant select, insert, update, delete on public.production_stock to authenticated;
grant select, insert, update, delete on public.production_stock_movements to authenticated;

grant all on public.production_stock to service_role;
grant all on public.production_stock_movements to service_role;

commit;
