-- PROPOSED COMPATIBILITY RECOVERY ONLY; no automatic application rollback.
-- Keep the reviewed bounded producer and additive receipt/read contract.
-- Replace ONLY its new SQL writer, using the unchanged pre-release transaction
-- engine. No data restore, history deletion, trigger/ACL change or old app cap.
begin;
do $$begin
 if md5(pg_get_functiondef('public.houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)'::regprocedure))<>'1b829d1da85503b30a7543d804d465e8'
 or md5(pg_get_functiondef('public.houseos_front_desk_house_fingerprint(text,text,uuid,bigint,jsonb)'::regprocedure))<>'95a30acaf919bb501a3a27c43fe8b865'
 or md5(pg_get_functiondef('public.houseos_read_front_desk_house_receipt(text,text,uuid,bigint,jsonb)'::regprocedure))<>'40e6db680d29c053e0f551bf6f005d9e'
 or md5(pg_get_functiondef('public.houseos_commit_shared_documents(jsonb,jsonb,text)'::regprocedure))<>'7d3fd667037ea6cfd5cfdf274834d09b'
 or md5(pg_get_functiondef('public.houseos_guard_case_commissioning_history()'::regprocedure))<>'9ce8b34e2fc3d22ca5e1620dd83fef32'
 or md5(pg_get_functiondef('public.houseos_journal_shared_revision()'::regprocedure))<>'0bedc08c4966b663db6097f3417004dc' then raise exception 'Recovery source differs; stop and inspect committed state';end if;
 if (select count(*) from pg_trigger where tgrelid='public.houseos_shared_documents'::regclass and not tgisinternal and tgenabled in ('O','A') and (tgname,tgfoid) in (('houseos_case_commissioning_history_guard','public.houseos_guard_case_commissioning_history()'::regprocedure),('houseos_shared_revision_journal','public.houseos_journal_shared_revision()'::regprocedure)))<>2 then raise exception 'Active history guard and journal required';end if;
 if has_function_privilege('anon','public.houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)','EXECUTE')
 or not has_function_privilege('service_role','public.houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)','EXECUTE')
 or (select proowner from pg_proc where oid='public.houseos_commit_front_desk_house_delta(text,text,uuid,bigint,jsonb)'::regprocedure)<>(select proowner from pg_proc where oid='public.houseos_commit_shared_documents(jsonb,jsonb,text)'::regprocedure) then raise exception 'Recovery owner/permissions differ';end if;
end$$;
create or replace function public.houseos_commit_front_desk_house_delta(p_property text,p_actor text,p_request uuid,p_revision bigint,p_delta jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare fingerprint text;receipt jsonb;legacy_result jsonb;h public.houseos_shared_documents%rowtype;
 next_state jsonb;prior_rows jsonb;incoming jsonb;changes jsonb;prior jsonb;g jsonb;merged jsonb;key text;stamp timestamptz;
 case_fields text[]:=array['id','time','guest','category','severity','detail','immediateAction','guestOwner','opsOwner','status','containment','roomId','location','reservationID','blockedUnitIds','followUpStatus','followUpDue','followUpHistory','guestOutcome','noShow','lifecycleVersion','followUpNote','guestOutcomeAt','guestOutcomeBy'];
 task_fields text[]:=array['id','title','role','desiredOutcome','acceptanceCriteria','evidencePolicy','verificationPolicy','status','owner','dueAt','source','sourceRef','evidence'];
 source_fields text[]:=array['reservationID','guestName','detectionKind','path','nights','checkIn','checkOut','sourceStatus','operatingDate','observedAt','lastObservedAt'];
begin
 fingerprint:=public.houseos_front_desk_house_fingerprint(p_property,p_actor,p_request,p_revision,p_delta);
 -- Same admission lock as every existing ordinary/multi-document House writer.
 perform pg_advisory_xact_lock(hashtextextended('house',0));
 receipt:=public.houseos_read_front_desk_house_receipt(p_property,p_actor,p_request,p_revision,p_delta);
 if receipt->'ok'='true'::jsonb then return receipt;end if;
 select * into h from public.houseos_shared_documents where scope='house' for update;
 if not found then raise exception 'Canonical House is unavailable';end if;
 if h.revision<>p_revision then return jsonb_build_object('ok',false,'conflict',true,'currentRevision',h.revision);end if;
 -- The unchanged H1B engine below restores the full canonical archive.
 -- Carry only operational state through this compatibility wrapper.
 next_state:=h.state_json-'developmentTaskArchive';
 for key in select unnest(array['guestCases','tasks','auditTrail']) loop
  prior_rows:=next_state->key;
  if jsonb_typeof(prior_rows) is distinct from 'array' then raise exception 'Canonical Front Desk collection unavailable';end if;
  if (select count(*)<>count(distinct x->>'id') or count(*)<>count(x->>'id') from jsonb_array_elements(prior_rows)x) then raise exception 'Ambiguous canonical record identity';end if;
  incoming:=p_delta->(case key when 'guestCases' then 'caseUpserts' when 'tasks' then 'taskUpserts' else 'auditAdditions' end);
  if jsonb_array_length(incoming)=0 then continue;end if;
  if exists(select 1 from jsonb_array_elements(incoming)x where jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'id') is distinct from 'string' or length(x->>'id') not between 1 and 500)
  or (select count(*)<>count(distinct x->>'id') from jsonb_array_elements(incoming)x) then raise exception 'Invalid or duplicate Front Desk identity';end if;
  select coalesce(jsonb_object_agg(x->>'id',x),'{}'::jsonb) into changes from jsonb_array_elements(incoming)x;
  for g in select value from jsonb_array_elements(incoming) loop
   select value into prior from jsonb_array_elements(prior_rows) where value->>'id'=g->>'id';
   if key='guestCases' then
    if (g->>'id')!~'^FD-AUTO-(LATE|NOSHOW|MOVE)-.+$'
    or g->>'category' is distinct from (case when g->>'id' like 'FD-AUTO-LATE-%' then 'Late checkout' when g->>'id' like 'FD-AUTO-NOSHOW-%' then 'No-show' else 'Room move turnover' end)
    or (g-case_fields) is distinct from coalesce(prior-case_fields,'{}'::jsonb)
    or prior is null and (g->>'status' is distinct from 'OPEN' or g->'containment' is distinct from 'false'::jsonb or g->>'guestOutcome' is distinct from 'UNKNOWN') then raise exception 'Non-producer case changes denied' using errcode='42501';end if;
    if prior->'noShow' is not null and ((g->'noShow')-source_fields) is distinct from ((prior->'noShow')-source_fields) then raise exception 'No-show human outcomes must be preserved' using errcode='42501';end if;
    if g->'followUpHistory' is distinct from prior->'followUpHistory' then
     if jsonb_typeof(g->'followUpHistory') is distinct from 'array' or prior->'followUpHistory' is not null and jsonb_typeof(prior->'followUpHistory')<>'array'
     or jsonb_array_length(g->'followUpHistory')<jsonb_array_length(coalesce(prior->'followUpHistory','[]'::jsonb)) then raise exception 'Case follow-up history must be retained' using errcode='42501';end if;
     if exists(select 1 from jsonb_array_elements(coalesce(prior->'followUpHistory','[]'::jsonb))with ordinality a(x,ord) where x is distinct from g->'followUpHistory'->(ord::int-1))
     or exists(select 1 from jsonb_array_elements(g->'followUpHistory')with ordinality a(x,ord) where ord>jsonb_array_length(coalesce(prior->'followUpHistory','[]'::jsonb)) and (x->>'recordedBy' is distinct from p_actor or x->>'outcome' is distinct from 'RECOVERED' or x-array['outcome','note','recordedAt','recordedBy']<>'{}'::jsonb)) then raise exception 'Case follow-up history must be retained' using errcode='42501';end if;
    end if;
   elsif key='tasks' then
    if (g->>'id')!~'^frontdesk-closing-source-[0-9]{4}-[0-9]{2}-[0-9]{2}$' or g->>'verificationPolicy' is distinct from 'SYSTEM'
    or g->>'role' is distinct from 'RECEPTION' or g->>'source' is distinct from 'MANUAL' or coalesce(g->>'status','') not in ('OPEN','VERIFIED')
    or (g-task_fields) is distinct from coalesce(prior-task_fields,'{}'::jsonb) then raise exception 'Non-producer task changes denied' using errcode='42501';end if;
   else
    if prior is not null or g-array['id','time','type','actor','record','occurredAt','source']<>'{}'::jsonb
    or g->>'type' is distinct from 'FRONT_DESK_AUTOMATION' or g->>'actor' is distinct from p_actor or g->>'source' is distinct from 'HOUSE_OS'
    or jsonb_typeof(g->'record') is distinct from 'string' or length(g->>'record')>2000
    or jsonb_typeof(g->'time') is distinct from 'string' or jsonb_typeof(g->'occurredAt') is distinct from 'string' then raise exception 'Existing audit or attribution changes denied' using errcode='42501';end if;
   end if;
  end loop;
  -- Preserve every existing record and its position; cases/audits prepend new
  -- records, closing tasks append. No historical audit truncation/replacement.
  select coalesce(jsonb_agg(coalesce(changes->(x->>'id'),x) order by ord),'[]'::jsonb) into merged from jsonb_array_elements(prior_rows) with ordinality a(x,ord);
  select coalesce(jsonb_agg(x order by ord),'[]'::jsonb) into incoming from jsonb_array_elements(incoming) with ordinality a(x,ord) where not exists(select 1 from jsonb_array_elements(prior_rows)p where p->>'id'=x->>'id');
  next_state:=jsonb_set(next_state,array[key],case when key='tasks' then merged||incoming else incoming||merged end);
 end loop;
 -- Compatibility recovery: reuse the unchanged legacy atomic House engine.
 -- The bounded protocol, canonical audit merge and operation receipt stay intact.
 -- The legacy engine still builds its full response INSIDE PostgreSQL; it never
 -- travels back through the application HTTP response. All history guards fire.
 legacy_result:=public.houseos_commit_shared_documents(jsonb_build_array(jsonb_build_object('scope','house','state',next_state,'expectedRevision',p_revision)),'[]'::jsonb,p_actor);
 if legacy_result->'ok' is distinct from 'true'::jsonb or legacy_result->'documents'->0->>'scope' is distinct from 'house'
 or (legacy_result->'documents'->0->>'revision')::bigint is distinct from p_revision+1 then raise exception 'Legacy House engine did not confirm its exact CAS';end if;
 stamp:=(legacy_result->'documents'->0->>'updatedAt')::timestamptz;
 receipt:=jsonb_build_object('ok',true,'requestId',p_request,'propertyId',p_property,'actor',p_actor,'expectedRevision',p_revision,'revision',p_revision+1,'fingerprint',fingerprint,'committedAt',stamp,'replayed',false,'document',jsonb_build_object('scope','house','revision',p_revision+1));
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'FRONT_DESK_HOUSE_COMMITTED','FRONT_DESK',p_request::text,'HOUSE','house',p_actor,p_request::text,receipt);
 return receipt;
end$$;
notify pgrst,'reload schema';
commit;
