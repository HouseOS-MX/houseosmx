-- DRAFT / NOT INSTALLED. Execute this one statement alone, outside a transaction.
-- Run preflight.sql first. Do not use IF NOT EXISTS or silently replace an index.
create index concurrently houseos_operational_events_human_requirement_idx
 on public.houseos_operational_events(requirement_id,id)
 where (actor not like 'SYSTEM%' or person_id is not null or coalesce(payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or payload_json->>'actorUserId' is not null);
