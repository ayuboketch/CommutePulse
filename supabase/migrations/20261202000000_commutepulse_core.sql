-- CommutePulse core schema. Apply with Supabase CLI or the SQL editor.
create extension if not exists postgis with schema extensions;

create type public.commute_mode as enum ('commuter', 'car', 'motorbike');
create type public.road_report_type as enum ('accident', 'rain_flood', 'roadworks', 'fare_spike', 'police_check', 'boda_shortcut');
create type public.news_category as enum ('politics', 'tech', 'transport', 'business', 'sports');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  avatar_url text,
  active_mode public.commute_mode not null default 'commuter',
  vehicle_km_per_litre numeric(4,1) not null default 12.5 check (vehicle_km_per_litre > 0),
  fuel_type text not null default 'petrol' check (fuel_type in ('petrol', 'diesel')),
  updated_at timestamptz not null default now()
);

create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (new.id, new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'avatar_url')
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create table public.epra_fuel_prices (
  id uuid primary key default gen_random_uuid(), town text not null default 'Nairobi',
  petrol_price numeric(6,2) not null check (petrol_price > 0),
  diesel_price numeric(6,2) not null check (diesel_price > 0),
  baseline_diesel_price numeric(6,2) not null check (baseline_diesel_price > 0),
  effective_from date not null, effective_to date not null,
  created_at timestamptz not null default now(), check (effective_to >= effective_from)
);
create index epra_fuel_prices_town_effective_idx on public.epra_fuel_prices (town, effective_from desc);

create table public.commute_schedules (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null, mode public.commute_mode not null,
  window_slot text not null check (window_slot in ('morning_rush', 'midday', 'evening_rush', 'custom')),
  origin_name text not null, origin_coords extensions.geography(point, 4326) not null,
  dest_name text not null, dest_coords extensions.geography(point, 4326) not null,
  target_arrival_time time not null, distance_km numeric(5,2) not null check (distance_km > 0),
  base_fare_kes numeric(6,2) not null default 70 check (base_fare_kes >= 0),
  notify_minutes_before int not null default 30 check (notify_minutes_before between 0 and 240),
  is_active boolean not null default true, created_at timestamptz not null default now()
);
create index commute_schedules_user_active_idx on public.commute_schedules (user_id, is_active);

create table public.road_reports (
  id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete set null,
  report_type public.road_report_type not null,
  applicable_modes public.commute_mode[] not null default array['commuter','car','motorbike']::public.commute_mode[],
  verified_fare_kes numeric(6,2) check (verified_fare_kes is null or verified_fare_kes >= 0),
  severity int not null default 2 check (severity between 1 and 3),
  location extensions.geography(point, 4326) not null,
  note text check (note is null or char_length(note) <= 280), upvotes int not null default 1 check (upvotes >= 0),
  expires_at timestamptz not null default (now() + interval '60 minutes'), created_at timestamptz not null default now()
);
create index road_reports_geo_idx on public.road_reports using gist (location);
create index road_reports_expires_idx on public.road_reports (expires_at);

create table public.news_articles (
  id uuid primary key default gen_random_uuid(), external_id text unique not null,
  category public.news_category not null, title text not null, summary text, source_name text not null,
  article_url text not null, image_url text, published_at timestamptz not null, created_at timestamptz not null default now()
);
create index news_articles_published_idx on public.news_articles (published_at desc);
create index news_articles_category_published_idx on public.news_articles (category, published_at desc);

create function public.get_hazards_along_route(route_wkt text, buffer_meters integer default 400)
returns setof public.road_reports language sql stable security invoker set search_path = '' as $$
  select report.* from public.road_reports as report
  where report.expires_at > now()
    and extensions.st_dwithin(report.location, extensions.st_geogfromtext(route_wkt), greatest(0, least(buffer_meters, 5000)))
  order by report.created_at desc;
$$;

alter table public.profiles enable row level security;
alter table public.epra_fuel_prices enable row level security;
alter table public.commute_schedules enable row level security;
alter table public.road_reports enable row level security;
alter table public.news_articles enable row level security;
create policy "Users can read their profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "Users can create their profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "Users can update their profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Fuel prices are public" on public.epra_fuel_prices for select to anon, authenticated using (true);
create policy "Users manage their schedules" on public.commute_schedules for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Active reports are public" on public.road_reports for select to anon, authenticated using (expires_at > now());
create policy "Signed-in users can report roads" on public.road_reports for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can remove their own reports" on public.road_reports for delete to authenticated using ((select auth.uid()) = user_id);
create policy "News is public" on public.news_articles for select to anon, authenticated using (true);
grant select on public.epra_fuel_prices, public.road_reports, public.news_articles to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.commute_schedules to authenticated;
grant insert, delete on public.road_reports to authenticated;
grant execute on function public.get_hazards_along_route(text, integer) to anon, authenticated;

-- Schedule expired report cleanup with pg_cron or the application maintenance job.
