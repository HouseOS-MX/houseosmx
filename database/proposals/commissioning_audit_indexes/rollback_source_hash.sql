-- Separate Control approval required. Execute alone outside a transaction.
-- Remove only this reviewed added index; all original indexes and records remain.
drop index concurrently public.houseos_operational_events_human_source_ref_hash_idx;
