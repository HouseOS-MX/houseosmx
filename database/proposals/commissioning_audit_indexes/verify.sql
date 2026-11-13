-- Read-only post-build inspection. Both indexes must be VALID / READY / LIVE.
-- Compare each definition/predicate with the reviewed statements. No grant changes.
select c.relname,i.indisvalid,i.indisready,i.indislive,i.indisunique,am.amname,
 pg_get_indexdef(c.oid) definition,pg_get_expr(i.indpred,i.indrelid) predicate,pg_relation_size(c.oid) bytes
 from pg_class c join pg_index i on i.indexrelid=c.oid join pg_am am on am.oid=c.relam
 where c.oid in(to_regclass('public.houseos_operational_events_human_requirement_idx'),to_regclass('public.houseos_operational_events_human_source_ref_hash_idx')) order by c.relname;
