-- 043_price_update_alerts.sql
-- Tabla multi-tenant para alertas de precios de venta actualizados (etiquetas pendientes en góndola).

begin;

create table if not exists public.price_update_alerts (
  id text primary key default gen_random_uuid()::text,
  tenant_id text not null references public.tenants(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  product_name text not null,
  barcode text,
  image_url text,
  previous_price numeric(14,2) not null default 0,
  new_price numeric(14,2) not null default 0,
  source_type text not null default 'purchase',
  purchase_id text references public.purchases(id) on delete set null,
  approved_by text references public.users(id) on delete set null,
  acknowledged_by text references public.users(id) on delete set null,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists price_update_alerts_tenant_pending_idx
  on public.price_update_alerts(tenant_id, acknowledged_at, created_at desc);

create index if not exists price_update_alerts_product_idx
  on public.price_update_alerts(tenant_id, product_id)
  where acknowledged_at is null;

alter table public.price_update_alerts enable row level security;

drop policy if exists price_update_alerts_select_own_tenant on public.price_update_alerts;
create policy price_update_alerts_select_own_tenant
on public.price_update_alerts
for select
to authenticated
using (public.belongs_to_current_tenant(tenant_id));

drop policy if exists price_update_alerts_insert_own_tenant on public.price_update_alerts;
create policy price_update_alerts_insert_own_tenant
on public.price_update_alerts
for insert
to authenticated
with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists price_update_alerts_update_own_tenant on public.price_update_alerts;
create policy price_update_alerts_update_own_tenant
on public.price_update_alerts
for update
to authenticated
using (public.belongs_to_current_tenant(tenant_id))
with check (public.belongs_to_current_tenant(tenant_id));

drop policy if exists price_update_alerts_delete_own_tenant on public.price_update_alerts;
create policy price_update_alerts_delete_own_tenant
on public.price_update_alerts
for delete
to authenticated
using (public.belongs_to_current_tenant(tenant_id));

commit;
