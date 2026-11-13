-- DRAFT / NOT INSTALLED. Execute this one statement alone, outside a transaction.
-- Native hash equality rechecks the original text; no digest replaces source identity.
-- No text value is stored as a B-tree key, preserving existing long source references.
create index concurrently houseos_operational_events_human_source_ref_hash_idx
 on public.houseos_operational_events using hash(source_ref)
 where (actor not like 'SYSTEM%' or person_id is not null or coalesce(payload_json->'humanAttribution','{}'::jsonb)<>'{}'::jsonb or payload_json->>'actorUserId' is not null);
