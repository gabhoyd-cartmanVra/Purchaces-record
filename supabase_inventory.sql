-- NXTsavings: Inventario y Registro de Consumo
-- Ejecuta este script en Supabase -> SQL Editor -> New Query -> Run

create table if not exists public.inventory (
  id bigserial primary key,
  name text not null unique,
  category text not null default 'General',
  unit text not null default 'unidad',
  quantity integer not null default 0 check (quantity >= 0),
  min_stock integer not null default 2 check (min_stock >= 0),
  last_purchased_at text,
  last_week integer,
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_logs (
  id bigserial primary key,
  item_id bigint references public.inventory(id) on delete cascade,
  item_name text not null,
  action text not null check (action in ('in', 'out')),
  qty integer not null check (qty > 0),
  user_name text not null,
  week_num integer,
  created_at timestamptz not null default now()
);

-- Índices para consultas rápidas
create index if not exists idx_inventory_logs_created_at
  on public.inventory_logs (created_at desc);

create index if not exists idx_inventory_logs_week_num
  on public.inventory_logs (week_num);

-- Habilitar Row Level Security (RLS) y políticas públicas
-- para que funcione con la llave publishable/anon del frontend.
alter table public.inventory enable row level security;
alter table public.inventory_logs enable row level security;

drop policy if exists "Allow public access to inventory" on public.inventory;
create policy "Allow public access to inventory"
  on public.inventory
  for all
  using (true)
  with check (true);

drop policy if exists "Allow public access to inventory_logs" on public.inventory_logs;
create policy "Allow public access to inventory_logs"
  on public.inventory_logs
  for all
  using (true)
  with check (true);

-- Permisos explícitos para roles anon y authenticated (requerido en proyectos recientes de Supabase)
grant select, insert, update, delete on table public.inventory to anon, authenticated;
grant select, insert, update, delete on table public.inventory_logs to anon, authenticated;
grant usage, select on sequence public.inventory_id_seq to anon, authenticated;
grant usage, select on sequence public.inventory_logs_id_seq to anon, authenticated;
