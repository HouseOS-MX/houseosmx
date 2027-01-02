-- C-C503-01T draft ONLY. Not an applied/automatic migration. CONTROL must
-- separately review DDL, deployment, gate activation and execution.
-- SECURITY INVOKER; no PUBLIC/anon/authenticated access, no new table grants.
-- External Cloudbeds state and shared documents are NOT transaction-locked.
begin;
create or replace function public.houseos_reconcile_c503_original(
 p_expected jsonb,p_actor jsonb,p_reason text,p_source jsonb
) returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='3s' as $$
declare
 r public.houseos_requirements%rowtype;
 expected public.houseos_requirements%rowtype;
 receipt public.houseos_operational_events%rowtype;
 before_row jsonb; after_row jsonb; house_state jsonb; work_state jsonb;
 stamp timestamptz;
 guard jsonb; revision bigint; block_id text;
 original_id constant uuid := '0f290495-8192-4889-b6fd-223a00d43472';
 receipt_id constant uuid := 'bde58f08-8534-48d3-989b-8bebf423aa8a';
 correlation constant text := 'C503:restore-original:0f290495-8192-4889-b6fd-223a00d43472';
 source_ref constant text := 'turnover-2026-10-22-45643344957592-12:move:room-move:2026-10-22:64CCJ2Z4PK:45588218425473-13|45643344957592-12>45588218425473-13|45643344957592-15';
 scopes constant text[] := array['house','housekeeping-2026-10-22','cloudbeds-room-move-ledger-v1','frontdesk-late-checkout-2026-10-22','tools','access','requirement-lifecycle-v1'];
begin
 if current_user <> 'service_role' or not exists(
  select 1 from public.houseos_users u where u.id::text=p_actor->>'actorUserId'
  and u.active and u.role='Owner' and u.display_name=p_actor->>'actorName'
 ) or p_actor->>'actorRole' is distinct from 'Owner' then
  raise exception 'Authenticated Owner backend authority required';
 end if;
 if p_reason is null or length(btrim(p_reason))<20 or length(p_reason)>2000 or jsonb_typeof(p_expected) is distinct from 'object' then raise exception 'Invalid correction request'; end if;
 -- Acquire the one permitted row before testing the execution clock and source
 -- age. Waiting for a concurrent writer must not preserve old freshness proof.
 select * into r from public.houseos_requirements where id=original_id for update;
 if not found then raise exception 'Original Requirement missing'; end if;
 stamp:=pg_catalog.clock_timestamp();
 if to_char(timezone('America/Mexico_City',stamp)-interval '7 hours','YYYY-MM-DD')<>'2026-10-22'
  or p_source->>'date' is distinct from '2026-10-22'
  or p_source->>'propertyId' is distinct from '8335835769864192'
  or p_source->>'unitId' is distinct from '45643344957592-12'
  or p_source->>'workId' is distinct from 'turnover-2026-10-22-45643344957592-12'
  or p_source->>'sourceRef' is distinct from source_ref
  or p_source->>'sourceFreshness' is distinct from 'LIVE'
  or p_source->'housekeepingAvailable' is distinct from 'true'::jsonb
  or p_source->'occupied' is distinct from 'false'::jsonb
  or p_source->'released' is distinct from 'true'::jsonb
  or p_source->>'releaseState' is distinct from 'RELEASED'
  or coalesce(p_source->>'mappingConfidence','') not in ('EXACT_ID','EXACT_LABEL')
  or p_source->>'asOf' is null
  or (p_source->>'asOf')::timestamptz > stamp
  or stamp-(p_source->>'asOf')::timestamptz > interval '30 seconds' then
  raise exception 'Current exact authoritative source proof required';
 end if;
 if jsonb_typeof(p_source->'guards') is distinct from 'array'
  or jsonb_array_length(p_source->'guards')<>7
  or (select count(distinct g->>'scope') from jsonb_array_elements(p_source->'guards') g)<>7 then raise exception 'Complete shared-state assertions required'; end if;
 for guard in select value from jsonb_array_elements(p_source->'guards') loop
  if not (guard->>'scope'=any(scopes)) or guard->>'scope' is null then raise exception 'Unexpected assertion scope'; end if;
  select d.revision into revision from public.houseos_shared_documents d where d.scope=guard->>'scope';
  if coalesce(revision,0) is distinct from (guard->>'revision')::bigint then raise exception 'Shared state changed before correction'; end if;
 end loop;
 select state_json into house_state from public.houseos_shared_documents where scope='house';
 select state_json->'turnover-2026-10-22-45643344957592-12' into work_state from public.houseos_shared_documents where scope='housekeeping-2026-10-22';
 if house_state->>'operatingDate' is distinct from '2026-10-22'
  or work_state->>'status' is distinct from 'OPEN' or work_state->'evidence' is distinct from '[]'::jsonb
  or coalesce(work_state->'acceptance','null'::jsonb)<>'null'::jsonb or coalesce(work_state->'verifier','null'::jsonb)<>'null'::jsonb
  or exists(select 1 from public.houseos_shared_documents where scope='requirement-lifecycle-v1' and state_json->'controls' ? original_id::text) then
  raise exception 'Operating date, untouched work or human lifecycle control changed';
 end if;
 foreach block_id in array array['FD-AUTO-MOVE-64CCJ2Z4PK-45643344957592-12-2026-10-22','FD-AUTO-MOVE-5U8H4E58S9-45643344957592-12-2026-09-15'] loop
  if (select count(*) from jsonb_array_elements(house_state->'guestCases') c where c->>'id'=block_id and c->>'status'='OPEN' and c->'blockedUnitIds' ? '45643344957592-12')<>1 then raise exception 'Protected physical-discrepancy block changed'; end if;
 end loop;
 expected:=jsonb_populate_record(null::public.houseos_requirements,p_expected);
 if r.property_id<>'8335835769864192' or r.source<>'CLOUDBEDS' or r.source_ref<>source_ref
  or r.subject_type<>'ROOM' or r.subject_id<>'room-24'
  or r.requirement_key<>'8335835769864192:CLOUDBEDS:'||source_ref||':ROOM:room-24:std-cloudbeds-turnover'
  or r.created_at<>'2026-10-22T15:53:27.075Z'::timestamptz then raise exception 'Original immutable identity mismatch'; end if;
 select * into receipt from public.houseos_operational_events where id=receipt_id;
 if found then
  if receipt.requirement_id is distinct from original_id or receipt.property_id is distinct from '8335835769864192' or receipt.correlation_id is distinct from correlation or receipt.event_type is distinct from 'REQUIREMENT_UPDATED'
   or receipt.payload_json->>'correction' is distinct from 'C503_ORIGINAL_SUPERSESSION'
   or (to_jsonb(expected) is distinct from receipt.payload_json->'before' and to_jsonb(expected) is distinct from receipt.payload_json->'after') then raise exception 'Corrective receipt collision or request mismatch'; end if;
  return jsonb_build_object('alreadyApplied',true,'requirement',to_jsonb(r),'receiptId',receipt.id);
 end if;
 if to_jsonb(r) is distinct from to_jsonb(expected) then raise exception 'Original complete-row CAS mismatch'; end if;
 if r.status<>'SUPERSEDED' or r.updated_at<>'2026-10-22T15:59:02.856Z'::timestamptz
  or r.evidence_ids<>'[]'::jsonb or r.verification_json is not null or r.satisfied_at is not null
  or r.policy_json->>'source' is distinct from 'PUBLISHED_STANDARD'
  or r.policy_json->>'standardId' is distinct from 'std-cloudbeds-turnover'
  or r.policy_json->'standardVersion' is distinct from '1'::jsonb
  or r.policy_json->>'checklistId' is distinct from 'cl-cloudbeds-turnover'
  or r.policy_json->>'verificationPolicy' is distinct from 'INDEPENDENT'
  or r.policy_json->'independentVerification' is distinct from 'true'::jsonb
  or r.policy_json->'automaticAssignment' is distinct from 'false'::jsonb then raise exception 'Original status, version, evidence or pinned policy changed'; end if;
 if (select count(*) from public.houseos_operational_events where id in ('6005eb2a-670a-4dd5-88b8-f13b51bdaa74','15a87ce8-8bb4-4261-bb9b-6cdc2c12f92d') and requirement_id=original_id and property_id='8335835769864192' and event_type='REQUIREMENT_SUPERSEDED')<>2 then raise exception 'Original supersession history unavailable'; end if;
 before_row:=to_jsonb(r);
 update public.houseos_requirements set status='OPEN',updated_at=stamp
 where id=original_id and property_id='8335835769864192' and status='SUPERSEDED'
 and updated_at='2026-10-22T15:59:02.856Z'::timestamptz returning * into r;
 if not found then raise exception 'Conditional update did not succeed'; end if;
 after_row:=to_jsonb(r);
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,person_id,actor,correlation_id,payload_json)
 values(receipt_id,stamp,'8335835769864192','REQUIREMENT_UPDATED','HOUSE_OS',source_ref,'ROOM','room-24',original_id,p_actor->>'actorPersonId',p_actor->>'actorName',correlation,
  p_actor||jsonb_build_object('correction','C503_ORIGINAL_SUPERSESSION','reason',btrim(p_reason),'before',before_row,'after',after_row,'sourceEvidence',p_source,
   'erroneousSupersessionReceiptIds',jsonb_build_array('6005eb2a-670a-4dd5-88b8-f13b51bdaa74','15a87ce8-8bb4-4261-bb9b-6cdc2c12f92d'),
   'historicalSupersessionRelationshipEffective',false,'historicalContext','The retained related Requirement records the erroneous supersession; it no longer supersedes this current original demand.',
   'conditionalUpdateSucceeded',true,'externalStateTransactionLocked',false));
 -- An INSERT failure raises out of this function and rolls back the UPDATE.
 return jsonb_build_object('alreadyApplied',false,'requirement',after_row,'receiptId',receipt_id);
end;$$;
revoke all on function public.houseos_reconcile_c503_original(jsonb,jsonb,text,jsonb) from public,anon,authenticated;
grant execute on function public.houseos_reconcile_c503_original(jsonb,jsonb,text,jsonb) to service_role;
commit;
