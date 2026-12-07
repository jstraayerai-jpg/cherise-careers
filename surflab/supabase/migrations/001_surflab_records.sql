-- SurfLab optional sync table. One row per record; the app does the merging.
-- Run once in the Supabase SQL editor (or `supabase db push`) before turning sync on.
-- Row-level security restricts every row to the signed-in owner.

create table if not exists public.surflab_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, collection, id)
);

create index if not exists surflab_records_cursor on public.surflab_records (user_id, server_updated_at);

-- The pull cursor is the server's own write time, never the device clock.
create or replace function public.surflab_touch() returns trigger language plpgsql as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists surflab_touch on public.surflab_records;
create trigger surflab_touch before insert or update on public.surflab_records
  for each row execute function public.surflab_touch();

alter table public.surflab_records enable row level security;

drop policy if exists "own rows" on public.surflab_records;
create policy "own rows" on public.surflab_records
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
