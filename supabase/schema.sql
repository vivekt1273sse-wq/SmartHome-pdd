-- SmartHome Supabase Schema (PostgreSQL)
-- Run this in your Supabase SQL Editor to provision all tables, indexes, and RLS policies.

create extension if not exists "pgcrypto";

-- 1. User Profiles & SmartHome Preferences
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text default 'Home Owner',
  electricity_rate_per_kwh numeric(8,4) default 7.50,
  currency_symbol text default '₹',
  ai_autopilot_enabled boolean default true,
  eco_mode boolean default false,
  away_mode boolean default false,
  preferred_temp_c numeric(4,1) default 23.0,
  quiet_hours_start text default '23:00',
  quiet_hours_end text default '06:30',
  inactivity_light_off_mins integer default 20,
  email_alerts_enabled boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2. Rooms (Bedroom, Kitchen, Hall, Bathroom, etc.)
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  icon text default 'home',
  occupancy boolean default false,
  ambient_temp_c numeric(4,1) default 24.0,
  created_at timestamptz default now()
);

-- 3. Virtual Smart Devices (light, fan, ac, tv, door)
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null,
  type text not null check (type in ('light', 'fan', 'ac', 'tv', 'door')),
  is_on boolean default false,
  status text default 'standby',
  wattage_rating numeric(8,2) not null default 15,
  -- Flexible JSON state:
  -- light: { brightness: 0-100, colorTemp: 2700-6500 }
  -- fan: { speed: 1-5, oscillate: boolean }
  -- ac: { targetTemp: 16-30, mode: 'cool'|'eco'|'fan'|'dry', fanSpeed: 'auto'|'low'|'med'|'high' }
  -- tv: { volume: 0-100, channel: string, input: 'HDMI1'|'Stream'|'TV' }
  -- door: { locked: boolean, isOpen: boolean, autoLock: boolean }
  properties jsonb not null default '{}'::jsonb,
  last_active_at timestamptz default now(),
  updated_at timestamptz default now(),
  created_at timestamptz default now()
);

-- 4. AI & Time/Schedule Automation Rules
create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text default '',
  enabled boolean default true,
  trigger_type text not null check (trigger_type in ('schedule', 'preference', 'inactivity', 'energy_threshold')),
  schedule_time text, -- HH:MM 24h format
  days_of_week text[] default array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
  condition_json jsonb not null default '{}'::jsonb,
  action_json jsonb not null default '{}'::jsonb,
  last_triggered_at timestamptz,
  created_at timestamptz default now()
);

-- 5. Real-Time Activity Logs
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  room_name text,
  actor text not null default 'user' check (actor in ('user', 'ai', 'schedule', 'system')),
  action text not null,
  details text default '',
  created_at timestamptz default now()
);

-- 6. Energy Telemetry Logs (hourly/daily aggregates for analytics)
create table if not exists public.energy_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.devices(id) on delete cascade,
  device_name text not null,
  device_type text not null,
  room_name text not null,
  kwh_used numeric(10,4) not null default 0,
  estimated_cost numeric(10,4) not null default 0,
  recorded_at timestamptz not null default now()
);

-- Indexes for fast analytics & real-time queries
create index if not exists idx_rooms_user on public.rooms(user_id);
create index if not exists idx_devices_user_room on public.devices(user_id, room_id);
create index if not exists idx_rules_user on public.automation_rules(user_id);
create index if not exists idx_activity_user_time on public.activity_logs(user_id, created_at desc);
create index if not exists idx_energy_user_time on public.energy_logs(user_id, recorded_at desc);

-- Enable Row-Level Security
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.devices enable row level security;
alter table public.automation_rules enable row level security;
alter table public.activity_logs enable row level security;
alter table public.energy_logs enable row level security;

-- RLS Policies (users can only access their own home data)
create policy "Users manage own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "Users manage own rooms" on public.rooms
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own devices" on public.devices
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own automation_rules" on public.automation_rules
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own activity_logs" on public.activity_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own energy_logs" on public.energy_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', 'Home Owner')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Ensure Supabase API roles (authenticated & service_role) have table/sequence access
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to authenticated, service_role;
grant all on all sequences in schema public to authenticated, service_role;
alter default privileges in schema public grant all on tables to authenticated, service_role;
alter default privileges in schema public grant all on sequences to authenticated, service_role;
