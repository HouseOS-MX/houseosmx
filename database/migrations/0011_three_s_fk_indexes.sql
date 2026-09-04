create index if not exists houseos_requirements_signal_idx
  on public.houseos_requirements(signal_id) where signal_id is not null;
create index if not exists houseos_requirements_standard_idx
  on public.houseos_requirements(standard_id) where standard_id is not null;
create index if not exists houseos_operational_events_signal_idx
  on public.houseos_operational_events(signal_id) where signal_id is not null;
create index if not exists houseos_operational_events_standard_idx
  on public.houseos_operational_events(standard_id) where standard_id is not null;
