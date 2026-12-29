-- Run once in the Supabase SQL editor.
create type item_category as enum (
  'electronics','mobile_computer','home_appliance','footwear',
  'clothing_textile','bags_luggage','furniture','bicycle','other');
create type issue_code as enum (
  'zipper','tear_seam','sole_strap','cracked_screen','battery','no_power',
  'leak','mechanical_jam','broken_part','other');
create type severity_level as enum ('minor','moderate','severe','dangerous');
create type consent_method as enum ('phone_call','in_person','web_form','demo_placeholder');

create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  postal_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.technicians (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  shop_name text not null,
  phone text not null unique check (phone ~ '^\+[0-9]{8,15}$'),
  address text not null,
  postal_code text not null,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  categories item_category[] not null check (cardinality(categories) > 0),
  specialties text[] not null default '{}',
  working_hours jsonb not null default '{}' check (jsonb_typeof(working_hours) = 'object'),
  timezone text not null default 'Asia/Kolkata',
  consent_verified boolean not null default false,
  consent_date timestamptz,
  consent_method consent_method,
  consent_note text,              -- who agreed, and to what
  consent_withdrawn_at timestamptz,
  is_active boolean not null default true,
  last_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint consent_has_proof check (
    not consent_verified or (consent_date is not null and consent_method is not null))
);

create table public.diy_guides (
  id uuid primary key default gen_random_uuid(),
  category item_category not null,
  item_key text not null,
  issue_code issue_code not null,
  guide jsonb not null,
  source text not null default 'ai' check (source in ('ai','curated')),
  reviewed boolean not null default false,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category, item_key, issue_code)
);

create table public.scan_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  image_path text,
  item_name text,
  category item_category,
  issue_code issue_code,
  issue_summary text,
  severity severity_level,
  confidence real check (confidence between 0 and 1),
  postal_code text,
  outcome text not null,
  match_found boolean not null default false,
  matched_technician_id uuid references public.technicians(id) on delete set null,
  model text,
  created_at timestamptz not null default now()
);

create index on public.technicians using gin (categories);
create index on public.technicians (postal_code) where is_active and consent_verified;
create index on public.scan_logs (created_at desc);
create index on public.scan_logs (category, match_found);
create index on public.scan_logs (user_id);
create index on public.scan_logs (matched_technician_id);

create function public.touch_updated_at() returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;
create trigger t_users before update on public.users for each row execute function public.touch_updated_at();
create trigger t_tech before update on public.technicians for each row execute function public.touch_updated_at();
create trigger t_guides before update on public.diy_guides for each row execute function public.touch_updated_at();

-- RLS: the server uses the secret key (bypasses RLS). These policies limit browser access.
alter table public.users enable row level security;
alter table public.technicians enable row level security;
alter table public.diy_guides enable row level security;
alter table public.scan_logs enable row level security;

create policy "own profile read" on public.users for select to authenticated using ((select auth.uid()) = id);
create policy "own profile insert" on public.users for insert to authenticated with check ((select auth.uid()) = id);
create policy "own profile update" on public.users for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "public listed shops" on public.technicians for select to anon, authenticated
  using (is_active and consent_verified and consent_withdrawn_at is null);
create policy "reviewed guides" on public.diy_guides for select to anon, authenticated using (reviewed);
create policy "own scans" on public.scan_logs for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.users, public.technicians, public.diy_guides, public.scan_logs from anon, authenticated;
grant select, insert, update on public.users to authenticated;
grant select (id, shop_name, phone, address, postal_code, categories, specialties, working_hours, timezone,
  latitude, longitude, is_active, consent_verified, consent_withdrawn_at)
  on public.technicians to anon, authenticated;
grant select on public.diy_guides to anon, authenticated;
grant select on public.scan_logs to authenticated;
grant all on public.users, public.technicians, public.diy_guides, public.scan_logs to service_role;

-- Nearest consented shop: distance when coordinates exist, otherwise exact postal code.
create function public.match_technicians(
  p_category item_category, p_lat double precision default null,
  p_lng double precision default null, p_postal text default null, p_radius_km double precision default 10)
returns table (id uuid, shop_name text, phone text, address text, specialties text[],
  working_hours jsonb, timezone text, distance_km double precision)
language sql stable set search_path = public as $$
  select * from (
    select t.id, t.shop_name, t.phone, t.address, t.specialties, t.working_hours, t.timezone,
      case when p_lat is not null and p_lng is not null and t.latitude is not null and t.longitude is not null
      then 6371 * 2 * asin(sqrt(least(1, power(sin(radians(t.latitude - p_lat)/2),2) +
        cos(radians(p_lat)) * cos(radians(t.latitude)) * power(sin(radians(t.longitude - p_lng)/2),2))))
      end as distance_km
    from technicians t
    where t.is_active and t.consent_verified and t.consent_withdrawn_at is null
      and t.categories @> array[p_category]
      and (p_lat is not null or t.postal_code = p_postal)
  ) m
  where p_lat is null or m.distance_km <= p_radius_km
  order by m.distance_km nulls last limit 3
$$;
revoke execute on function public.match_technicians from public, anon, authenticated;
grant execute on function public.match_technicians to service_role;

-- Private photo bucket
insert into storage.buckets (id, name, public) values ('scans','scans',false) on conflict do nothing;
