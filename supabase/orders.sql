-- KITOZ BURGER: online orders and kitchen staff.
-- Lives in the same Supabase project as other apps, so everything starts with kz_.
--   Customers (not signed in)  can add an order. They can't read, change or delete any.
--   Staff (listed in kz_staff) can read orders and move them along (status only).
--   Anyone else signed in to the project sees nothing.

create table public.kz_staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role    text not null default 'staff' check (role in ('staff', 'admin'))   -- admin also sees the reports
);

create table public.kz_orders (
  id             uuid primary key default gen_random_uuid(),
  due            date not null,          -- the night it is for (set by the trigger)
  num            int  not null,          -- ticket number, from 1 each night (set by the trigger)
  pickup         timestamp,              -- chosen time on the shop's clock; empty = as soon as possible
  status         text not null default 'new' check (status in ('new', 'preparing', 'ready', 'done')),
  customer_name  text not null check (customer_name <> ''),
  customer_phone text not null default '',
  items          jsonb not null check (jsonb_typeof(items) = 'array' and items <> '[]' and octet_length(items::text) < 20000),
  notes          text not null default '',
  total          numeric(8, 2) not null check (total between 0 and 5000),
  created        timestamptz not null default now(),
  updated        timestamptz not null default now(),
  unique (due, num)
);
create index kz_orders_created on public.kz_orders (created);

create function public.kz_order_saved() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'America/Los_Angeles')::date;
begin
  new.updated := now();
  if tg_op = 'UPDATE' then return new; end if;

  perform pg_advisory_xact_lock(hashtext('kz_orders'));   -- one at a time, so no two orders share a number
  -- Stops someone flooding the kitchen. Far above a busy night; WhatsApp still works if it's ever reached.
  if (select count(*) from public.kz_orders where created > now() - interval '10 minutes') >= 40
  or (select count(*) from public.kz_orders where created > now() - interval '1 day') >= 300 then
    raise exception 'Too many orders right now';
  end if;

  new.created        := now();
  new.status         := 'new';
  new.customer_name  := left(btrim(new.customer_name), 80);
  new.customer_phone := left(new.customer_phone, 40);
  new.notes          := left(new.notes, 1000);
  new.due            := coalesce(new.pickup::date, today);
  if new.due < today or new.due > today + 70 then raise exception 'That pickup day is not available'; end if;
  new.num := 1 + coalesce((select max(num) from public.kz_orders where due = new.due), 0);
  return new;
end $$;
revoke all on function public.kz_order_saved() from public, anon, authenticated;
create trigger kz_order_saved before insert or update on public.kz_orders
  for each row execute function public.kz_order_saved();

alter table public.kz_staff  enable row level security;
alter table public.kz_orders enable row level security;
revoke all on public.kz_staff, public.kz_orders from anon, authenticated;
grant insert (pickup, customer_name, customer_phone, items, notes, total) on public.kz_orders to anon;
grant select on public.kz_staff, public.kz_orders to authenticated;
grant update (status) on public.kz_orders to authenticated;

create policy "Staff see their own role" on public.kz_staff for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Customers add orders" on public.kz_orders for insert to anon
  with check (status = 'new');
create policy "Staff read orders" on public.kz_orders for select to authenticated
  using (exists (select 1 from public.kz_staff s where s.user_id = (select auth.uid())));
create policy "Staff move orders along" on public.kz_orders for update to authenticated
  using (exists (select 1 from public.kz_staff s where s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.kz_staff s where s.user_id = (select auth.uid())));

alter publication supabase_realtime add table public.kz_orders;   -- new orders reach the screen at once
