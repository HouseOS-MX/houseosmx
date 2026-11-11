-- PROPOSAL ONLY. Combined Owner/DEVELOPMENT commissioning history contract.
-- Apply the reviewed private capacity and C room-move snapshot definitions in
-- the SAME approved transaction before this contract. No daily deletion replay.

create function public.houseos_commissioning_history_snapshot(p_property text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
with cap as materialized(select public.houseos_commissioning_capacity_snapshot(p_property) v),
cases as materialized(select public.houseos_commissioning_room_move_snapshot(p_property) v)
select jsonb_build_object('schemaVersion',1,'cutoffDay',cap.v->>'cutoffDay',
 'available',coalesce((cap.v->>'complete')::boolean,false) and coalesce((cases.v->>'available')::boolean,false),
 'complete',coalesce((cap.v->>'complete')::boolean,false) and coalesce((cases.v->>'complete')::boolean,false)
  and cap.v->>'cutoffDay'=cases.v->>'cutoffDay'
  and (select count(*)=count(distinct g->>'id') and count(*)=count(g->>'id') from public.houseos_shared_documents h,jsonb_array_elements(h.state_json->'guestCases')g where h.scope='house'),
 'capacity',cap.v,'roomMoves',cases.v,
 'eligible',(cap.v->>'eligible')::int+(cases.v->>'eligible')::int,
 'candidates',(cap.v->>'candidates')::int+(cases.v->>'candidates')::int,
 'token',md5(jsonb_build_object('property',p_property,'capacity',cap.v->>'token','roomMoves',cases.v->>'token')::text)) from cap,cases;
$$;

create function public.houseos_preview_commissioning_history(p_actor uuid,p_property text,p_receipt uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare s jsonb;receipt jsonb;mode jsonb;excluded jsonb;
begin
 perform public.houseos_commissioning_owner(p_actor,p_property);
 if p_receipt is not null then
  select payload_json into receipt from public.houseos_operational_events where id=p_receipt and property_id=p_property and event_type='COMMISSIONING_HISTORY';
  return jsonb_build_object('receipt',receipt);
 end if;
 select payload_json into receipt from public.houseos_operational_events where property_id=p_property and event_type='COMMISSIONING_HISTORY' order by occurred_at desc,id desc limit 1;
 select state_json into mode from public.houseos_shared_documents where scope='operating-mode';
 if mode->>'mode' is distinct from 'DEVELOPMENT' or mode->>'propertyId' is distinct from p_property or nullif(mode->>'goLiveAt','') is not null or exists(select 1 from jsonb_array_elements(coalesce(mode->'history','[]'::jsonb))x where x->>'to'='LIVE') then
  return jsonb_build_object('available',false,'reason','Available only during DEVELOPMENT before go-live.','lastReceipt',receipt);
 end if;
 s:=public.houseos_commissioning_history_snapshot(p_property);
 if not coalesce((s->>'complete')::boolean,false) or not coalesce((s->>'available')::boolean,false) then
  return jsonb_build_object('available',false,'complete',false,'reason','Complete current saved source, case, capacity and work evidence is unavailable. No empty scope or successful disposition is inferred.','lastReceipt',receipt);
 end if;
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into excluded from (
  select 'Capacity · '||key as key,value from jsonb_each(s->'capacity'->'exclusions')
  union all select 'Room moves · '||key,value from jsonb_each(s->'roomMoves'->'exclusions')) e;
 return jsonb_build_object('schemaVersion',1,'available',true,'complete',true,'cutoffDay',s->>'cutoffDay','eligible',s->'eligible','candidates',s->'candidates',
  'token',md5((s->>'token')||p_actor::text),'observedAt',clock_timestamp(),'lastReceipt',receipt,'exclusions',excluded,
  'classes',jsonb_build_object('capacity',(s->'capacity')-'entries'-'token',
   'roomMoves',((s->'roomMoves')-'entries'-'retained'-'token')||jsonb_build_object('affectedUnits',(select count(distinct e->>'unitId') from jsonb_array_elements(s->'roomMoves'->'entries')e))));
end;$$;

create function public.houseos_record_commissioning_history(p_actor uuid,p_property text,p_request uuid,p_token text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set lock_timeout='2s' as $$
declare name text;scope_name text;s jsonb;receipt jsonb;mode jsonb;doc jsonb;rev bigint;additions jsonb;cases jsonb;stamp timestamptz:=clock_timestamp();excluded jsonb;
begin
 name:=public.houseos_commissioning_owner(p_actor,p_property);
 if p_request is null or p_token is null or p_token!~'^[0-9a-f]{32}$' or length(btrim(coalesce(p_reason,'')))<8 or length(p_reason)>500 then raise exception 'Reviewed preview, request ID and reason required';end if;
 for scope_name in select x from unnest(array['capacity-control-ledger-v1','canonical:'||p_property||':pms-today','cloudbeds-room-move-ledger-v1','frontdesk-assignment-history','house','operating-mode','requirement-lifecycle-v1'])x order by x loop
  perform pg_advisory_xact_lock(hashtextextended(scope_name,0));
  perform 1 from public.houseos_shared_documents where scope=scope_name for update;
 end loop;
 select payload_json into receipt from public.houseos_operational_events where id=p_request;
 if receipt is not null then
  if not exists(select 1 from public.houseos_operational_events where id=p_request and property_id=p_property and event_type='COMMISSIONING_HISTORY') or receipt->>'actorUserId' is distinct from p_actor::text or receipt->>'previewToken' is distinct from p_token or receipt->>'reason' is distinct from btrim(p_reason) then raise exception 'Request ID belongs to a different operation' using errcode='42501';end if;
  return receipt||jsonb_build_object('replayed',true);
 end if;
 perform 1 from public.houseos_users where id=p_actor and active and role='Owner' for share;
 if not found then raise exception 'Active Owner required' using errcode='42501';end if;
 select state_json into mode from public.houseos_shared_documents where scope='operating-mode';
 if mode->>'mode' is distinct from 'DEVELOPMENT' or mode->>'propertyId' is distinct from p_property or nullif(mode->>'goLiveAt','') is not null or exists(select 1 from jsonb_array_elements(coalesce(mode->'history','[]'::jsonb))x where x->>'to'='LIVE') then raise exception 'Disabled outside pre-go-live DEVELOPMENT' using errcode='42501';end if;
 lock table public.houseos_requirements in share row exclusive mode;
 lock table public.houseos_operational_events in share row exclusive mode;
 s:=public.houseos_commissioning_history_snapshot(p_property);
 -- A request can wait for admission. Recheck actual wall-clock expiry after
 -- locks; statement_timestamp() alone would retain the request's start time.
 if not coalesce((s->>'complete')::boolean,false) or not coalesce((s->>'available')::boolean,false) or md5((s->>'token')||p_actor::text) is distinct from p_token
  or s->>'cutoffDay' is distinct from to_char(timezone('America/Mexico_City',clock_timestamp())-interval '7 hours','YYYY-MM-DD')
  or not exists(select 1 from public.houseos_shared_documents p where p.scope='canonical:'||p_property||':pms-today'
   and case when pg_input_is_valid(p.state_json->>'syncedAt','timestamptz') then (p.state_json->>'syncedAt')::timestamptz between clock_timestamp()-interval '5 minutes' and clock_timestamp() else false end
   and case when pg_input_is_valid(p.state_json->'data'->>'asOf','timestamptz') then (p.state_json->'data'->>'asOf')::timestamptz between clock_timestamp()-interval '5 minutes' and clock_timestamp() else false end) then
  return jsonb_build_object('conflict',true,'error','Saved sources, cases, work or freshness changed. Review a fresh complete preview.');
 end if;
 if (s->>'eligible')::int=0 then raise exception 'No eligible commissioning history';end if;
 stamp:=clock_timestamp();
 select coalesce(jsonb_agg(jsonb_build_object('caseId',e->>'caseId','disposition',jsonb_build_object(
  'schemaVersion',1,'kind','DEVELOPMENT_HISTORY','propertyId',p_property,'sourceDate',e->>'sourceDate','cutoffDay',s->>'cutoffDay',
  'requestId',p_request,'actorUserId',p_actor,'actor',name,'recordedAt',stamp,'reason',btrim(p_reason),'originalCaseFingerprint',e->>'version',
  'caseVersion',(e->>'caseVersion')::int,'originalStatus','OPEN','unitId',e->>'unitId','reservationID',e->>'reservationID',
  'sourceScope',s->'roomMoves'->>'sourceScope','sourceRevision',(s->'roomMoves'->>'sourceRevision')::bigint,'sourceConfirmedAt',s->'roomMoves'->>'sourceConfirmedAt',
  'requirementIds',e->'requirementIds','physicalReadiness','UNCONFIRMED')) order by e->>'caseId'),'[]'::jsonb) into cases from jsonb_array_elements(s->'roomMoves'->'entries')e;
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into excluded from (
  select 'Capacity · '||key as key,value from jsonb_each(s->'capacity'->'exclusions')
  union all select 'Room moves · '||key,value from jsonb_each(s->'roomMoves'->'exclusions'))e;
 receipt:=jsonb_build_object('schemaVersion',1,'requestId',p_request,'propertyId',p_property,'actorUserId',p_actor,'actor',name,'recordedAt',stamp,'reason',btrim(p_reason),
  'cutoffDay',s->>'cutoffDay','retired',s->'eligible','candidates',s->'candidates','exclusions',excluded,'previewToken',p_token,
  'classes',jsonb_build_object('capacity',jsonb_build_object('retired',s->'capacity'->'eligible'),
   'roomMoves',jsonb_build_object('retired',s->'roomMoves'->'eligible','unitCount',(select count(distinct e->>'unitId') from jsonb_array_elements(s->'roomMoves'->'entries')e),
    'requirementCount',(select count(distinct r) from jsonb_array_elements(s->'roomMoves'->'entries')e,jsonb_array_elements_text(e->'requirementIds')r))),
  'sourceScope',s->'roomMoves'->>'sourceScope','sourceRevision',s->'roomMoves'->'sourceRevision','sourceConfirmedAt',s->'roomMoves'->>'sourceConfirmedAt','caseDispositions',cases);
 -- Receipt and source disposition are one transaction. A failed write rolls
 -- back the receipt too; its identity also authenticates the trigger addition.
 insert into public.houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json)
 values(p_request,stamp,p_property,'COMMISSIONING_HISTORY','HOUSE_OS','commissioning-history','COMMISSIONING',p_request::text,name,p_request::text,receipt);
 if (s->'capacity'->>'eligible')::int>0 then
  select state_json,revision into doc,rev from public.houseos_shared_documents where scope='requirement-lifecycle-v1';
  select jsonb_object_agg(e->>'id',jsonb_build_object('requirementId',e->>'id','dependencyIds','[]'::jsonb,'updatedAt',stamp,'statusOverride','CANCELLED',
   'cancellation',jsonb_build_object('reason','COMMISSIONING HISTORY · '||btrim(p_reason),'evidence','Past source-inactive untouched capacity control; source and work history retained. No restored capacity claimed.','cancelledAt',stamp,'cancelledBy',name),
   'commissioningHistory',jsonb_build_object('kind','COMMISSIONING_HISTORY','propertyId',p_property,'controlId',e->>'controlId','sourceRef',e->>'sourceRef','serviceDate',e->>'serviceDate','cutoffDay',s->>'cutoffDay','requestId',p_request,'recordedAt',stamp))) into additions from jsonb_array_elements(s->'capacity'->'entries')e;
  insert into public.houseos_shared_documents(scope,revision,state_json,updated_at,updated_by)
  values('requirement-lifecycle-v1',coalesce(rev,0)+1,coalesce(doc,'{}'::jsonb)||jsonb_build_object('controls',coalesce(doc->'controls','{}'::jsonb)||additions),stamp,name)
  on conflict on constraint houseos_shared_documents_pkey do update set revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 end if;
 if jsonb_array_length(cases)>0 then
  update public.houseos_shared_documents h set state_json=jsonb_set(h.state_json,'{guestCases}',
   (select jsonb_agg(case when e is null then g else g||jsonb_build_object('commissioningDisposition',e->'disposition') end order by ord)
    from jsonb_array_elements(h.state_json->'guestCases')with ordinality a(g,ord)
    left join lateral(select value e from jsonb_array_elements(cases) where value->>'caseId'=g->>'id')x on true)),
   revision=revision+1,updated_at=stamp,updated_by=name where h.scope='house';
 end if;
 return receipt;
end;$$;

create function public.houseos_guard_case_commissioning_history()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare prior_cases jsonb;next_cases jsonb;g jsonb;prior jsonb;metadata jsonb;restored jsonb:='[]'::jsonb;
begin
 if tg_op='INSERT' then
  if new.scope<>'house' then return new;end if;
  -- Shared CAS uses INSERT ... ON CONFLICT. Its BEFORE INSERT phase must
  -- compare with canonical history too, before the UPDATE trigger runs.
  select case when jsonb_typeof(state_json->'guestCases')='array' then state_json->'guestCases' else '[]'::jsonb end into prior_cases from public.houseos_shared_documents where scope='house' for update;
  prior_cases:=coalesce(prior_cases,'[]'::jsonb);
 else if old.scope<>'house' then if tg_op='DELETE' then return old;else return new;end if;end if;
  prior_cases:=case when jsonb_typeof(old.state_json->'guestCases')='array' then old.state_json->'guestCases' else '[]'::jsonb end;
 end if;
 if tg_op='DELETE' then
  if exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null) then raise exception 'Commissioning cases and their history must be retained' using errcode='40001';end if;return old;
 end if;
 next_cases:=case when jsonb_typeof(new.state_json->'guestCases')='array' then new.state_json->'guestCases' else '[]'::jsonb end;
 if not exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null)
  and not exists(select 1 from jsonb_array_elements(next_cases)c where c->'commissioningDisposition' is not null) then return new;end if;
 if (select count(*)<>count(distinct c->>'id') or count(*)<>count(c->>'id') from jsonb_array_elements(next_cases)c) then raise exception 'Case identity is ambiguous; commissioning history retained' using errcode='40001';end if;
 if exists(select 1 from jsonb_array_elements(prior_cases)c where c->'commissioningDisposition' is not null and not exists(select 1 from jsonb_array_elements(next_cases)n where n->>'id'=c->>'id')) then raise exception 'Commissioning cases and references must be retained' using errcode='40001';end if;
 for g in select value from jsonb_array_elements(next_cases) loop
  select value into prior from jsonb_array_elements(prior_cases) where value->>'id'=g->>'id';
  metadata:=g->'commissioningDisposition';
  if prior->'commissioningDisposition' is not null then
   if metadata is null or metadata='null'::jsonb then g:=g||jsonb_build_object('commissioningDisposition',prior->'commissioningDisposition');
   elsif metadata is distinct from prior->'commissioningDisposition' then raise exception 'Commissioning history is server-owned and immutable' using errcode='42501';end if;
  elsif metadata is not null then
   if prior is null or g-'commissioningDisposition' is distinct from prior or metadata->>'originalCaseFingerprint' is distinct from md5(prior::text)
    or not exists(select 1 from public.houseos_operational_events e,jsonb_array_elements(e.payload_json->'caseDispositions')d
      where e.id=case when metadata->>'requestId'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (metadata->>'requestId')::uuid end
       and e.property_id=metadata->>'propertyId' and e.event_type='COMMISSIONING_HISTORY'
       and e.xmin::text=mod(pg_current_xact_id()::text::numeric,4294967296)::text
       and d->>'caseId'=g->>'id' and d->'disposition'=metadata) then
    raise exception 'Commissioning disposition requires its exact atomic Owner receipt' using errcode='42501';
   end if;
  end if;
  restored:=restored||jsonb_build_array(g);
 end loop;
 new.state_json:=jsonb_set(new.state_json,'{guestCases}',restored);
 return new;
end;$$;
create trigger houseos_case_commissioning_history_guard before insert or update or delete on public.houseos_shared_documents for each row execute function public.houseos_guard_case_commissioning_history();
revoke all on function public.houseos_commissioning_history_snapshot(text),public.houseos_guard_case_commissioning_history(),public.houseos_commissioning_capacity_snapshot(text),public.houseos_guard_capacity_commissioning_history() from public,anon,authenticated,service_role;
revoke all on function public.houseos_preview_commissioning_history(uuid,text,uuid),public.houseos_record_commissioning_history(uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.houseos_preview_commissioning_history(uuid,text,uuid),public.houseos_record_commissioning_history(uuid,text,uuid,text,text) to service_role;
