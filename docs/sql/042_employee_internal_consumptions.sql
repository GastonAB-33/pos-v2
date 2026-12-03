-- 042_employee_internal_consumptions.sql
-- Tabla para seguimiento de Consumo Propio en el local por cada empleado
-- (separada de Cuenta Corriente / retiros a domicilio que generan deuda en el sueldo).

begin;

create table if not exists public.employee_internal_consumptions (
  id text primary key default gen_random_uuid()::text,
  tenant_id text not null references public.tenants(id) on delete cascade,
  employee_id text not null references public.employees(id) on delete cascade,
  items jsonb not null default '[]'::jsonb,
  total_sale_value numeric(14,2) not null default 0,
  total_cost_value numeric(14,2) not null default 0,
  notes text,
  created_by text references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists employee_internal_consumptions_tenant_emp_idx
  on public.employee_internal_consumptions(tenant_id, employee_id, created_at desc);

alter table public.employee_internal_consumptions enable row level security;

drop policy if exists employee_internal_consumptions_select_own_tenant on public.employee_internal_consumptions;
create policy employee_internal_consumptions_select_own_tenant
on public.employee_internal_consumptions
for select
to authenticated
using (
  public.belongs_to_current_tenant(tenant_id)
  and public.can_read_module('empleados')
);

drop policy if exists employee_internal_consumptions_insert_own_tenant on public.employee_internal_consumptions;
create policy employee_internal_consumptions_insert_own_tenant
on public.employee_internal_consumptions
for insert
to authenticated
with check (
  public.belongs_to_current_tenant(tenant_id)
  and public.can_write_module('empleados')
);

drop policy if exists employee_internal_consumptions_update_own_tenant on public.employee_internal_consumptions;
create policy employee_internal_consumptions_update_own_tenant
on public.employee_internal_consumptions
for update
to authenticated
using (
  public.belongs_to_current_tenant(tenant_id)
  and public.can_write_module('empleados')
)
with check (
  public.belongs_to_current_tenant(tenant_id)
  and public.can_write_module('empleados')
);

drop policy if exists employee_internal_consumptions_delete_own_tenant on public.employee_internal_consumptions;
create policy employee_internal_consumptions_delete_own_tenant
on public.employee_internal_consumptions
for delete
to authenticated
using (
  public.belongs_to_current_tenant(tenant_id)
  and public.can_write_module('empleados')
);

commit;
