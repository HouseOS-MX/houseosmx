-- House OS Senses: generic physical-signal backbone + first Music Sense.
-- Browser roles intentionally receive no table access. Sensing flows through
-- authenticated House OS server/Edge Function code using the service role.

create table if not exists public.houseos_sense_devices (
  id uuid primary key default gen_random_uuid(),
  client_id text not null unique,
  property_id text not null,
  zone text not null,
  name text not null,
  sense_type text not null default 'audio_music',
  status text not null default 'offline' check (status in ('online','offline','error')),
  capabilities jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  last_heartbeat_at timestamptz,
  last_observation_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists houseos_sense_devices_property_idx
  on public.houseos_sense_devices (property_id, zone);

create table if not exists public.houseos_sense_observations (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.houseos_sense_devices(id) on delete cascade,
  property_id text not null,
  occurred_at timestamptz not null,
  observation_type text not null,
  numeric_value numeric,
  text_value text,
  unit text,
  confidence numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),
  payload_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists houseos_sense_observations_property_time_idx
  on public.houseos_sense_observations (property_id, occurred_at desc);
create index if not exists houseos_sense_observations_type_time_idx
  on public.houseos_sense_observations (observation_type, occurred_at desc);
create index if not exists houseos_sense_observations_device_time_idx
  on public.houseos_sense_observations (device_id, occurred_at desc);

create table if not exists public.houseos_music_detections (
  id uuid primary key default gen_random_uuid(),
  observation_id uuid unique references public.houseos_sense_observations(id) on delete set null,
  device_id uuid not null references public.houseos_sense_devices(id) on delete cascade,
  property_id text not null,
  detected_at timestamptz not null,
  provider text not null,
  artist text not null,
  title text not null,
  album text,
  release_date date,
  label text,
  provider_timecode text,
  song_link text,
  confidence numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),
  level_dbfs numeric,
  sample_seconds numeric,
  raw_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists houseos_music_detections_property_time_idx
  on public.houseos_music_detections (property_id, detected_at desc);
create index if not exists houseos_music_detections_device_time_idx
  on public.houseos_music_detections (device_id, detected_at desc);
create index if not exists houseos_music_detections_track_idx
  on public.houseos_music_detections (property_id, artist, title, detected_at desc);

alter table public.houseos_sense_devices enable row level security;
alter table public.houseos_sense_observations enable row level security;
alter table public.houseos_music_detections enable row level security;

revoke all on public.houseos_sense_devices from anon, authenticated;
revoke all on public.houseos_sense_observations from anon, authenticated;
revoke all on public.houseos_music_detections from anon, authenticated;

grant select, insert, update, delete on public.houseos_sense_devices to service_role;
grant select, insert, update, delete on public.houseos_sense_observations to service_role;
grant select, insert, update, delete on public.houseos_music_detections to service_role;
