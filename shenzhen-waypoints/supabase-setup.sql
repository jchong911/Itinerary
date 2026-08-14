-- Run this whole file once in the Supabase SQL Editor (SQL Editor -> New query -> paste -> Run).
-- It creates the "places" table and opens it up for public read/write, matching
-- the "open, no login" access model chosen for this app: anyone with your
-- site's URL can add, edit, or delete places. That's fine for a small private
-- trip-planning link shared with people you trust; if you ever want to lock it
-- down, swap the policies below for ones that check auth.uid().

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_zh text not null default '',
  category text not null default 'other',
  baidu_url text not null,
  description text not null default '',
  reference_point text not null default 'Luohu Checkpoint',
  distances jsonb not null default '[]'::jsonb,
  screenshots jsonb not null default '[]'::jsonb,
  x double precision not null,
  y double precision not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- keep updated_at current automatically, on every UPDATE
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists places_set_updated_at on public.places;
create trigger places_set_updated_at
  before update on public.places
  for each row execute function public.set_updated_at();

alter table public.places enable row level security;

drop policy if exists "public can read places" on public.places;
create policy "public can read places" on public.places for select using (true);

drop policy if exists "public can insert places" on public.places;
create policy "public can insert places" on public.places for insert with check (true);

drop policy if exists "public can update places" on public.places;
create policy "public can update places" on public.places for update using (true) with check (true);

drop policy if exists "public can delete places" on public.places;
create policy "public can delete places" on public.places for delete using (true);

-- Storage policies for the "screenshots" bucket. Create the bucket itself
-- first in the dashboard (Storage -> New bucket -> name it exactly
-- "screenshots" -> toggle "Public bucket" ON -> Create), then run this part.

drop policy if exists "public can read screenshots" on storage.objects;
create policy "public can read screenshots" on storage.objects
  for select using (bucket_id = 'screenshots');

drop policy if exists "public can upload screenshots" on storage.objects;
create policy "public can upload screenshots" on storage.objects
  for insert with check (bucket_id = 'screenshots');

drop policy if exists "public can delete screenshots" on storage.objects;
create policy "public can delete screenshots" on storage.objects
  for delete using (bucket_id = 'screenshots');
