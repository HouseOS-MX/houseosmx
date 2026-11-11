import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import type {PGlite} from '@electric-sql/pglite';
import {capacityDatabase,reset,document,requirement,seedCapacity,operatingDay,OWNER,PROPERTY,id} from './commissioning-capacity-fixture';
let db:PGlite;let caseId:string;
beforeAll(async()=>{db=await capacityDatabase();},30000);afterAll(()=>db?.close());
const read=async(scope:string)=>(await db.query<any>('select state_json from houseos_shared_documents where scope=$1',[scope])).rows[0].state_json;
const preview=async()=>(await db.query<any>('select houseos_preview_commissioning_history($1,$2) value',[OWNER,PROPERTY])).rows[0].value;
const action=async(token:string,request=randomUUID())=>(await db.query<any>('select houseos_record_commissioning_history($1,$2,$3,$4,$5) value',[OWNER,PROPERTY,request,token,'Synthetic combined commissioning disposition'])).rows[0].value;
const rows=async(table:string)=>(await db.query('select * from '+table+' order by 1')).rows;
beforeEach(async()=>{
 await reset(db);const day=await operatingDay(db),past=(await db.query<any>("select to_char(timezone('America/Mexico_City',statement_timestamp())-interval '31 hours','YYYY-MM-DD') past")).rows[0].past;
 const make=(r:string,unit:string,room='room-1')=>({id:`FD-AUTO-MOVE-${r}-${unit}-${past}`,time:'15:22',guest:'SYNTHETIC ONLY',reservationID:r,roomId:room,category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',status:'OPEN',severity:'medium',containment:false,guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED',guestOwner:'Reception',opsOwner:'Cleaning',detail:'Original synthetic evidence',blockedUnitIds:[unit]});
 const eligible=make('PAST','123-1');caseId=eligible.id;
 await document(db,'house',{operatingDate:day,rooms:{'room-1':'UNKNOWN','room-2':'BLOCKED'},roomControls:{},tasks:[],developmentTaskArchive:[{operatingDate:'retained-day',tasks:[{id:'retained-manual-task',status:'OPEN'}]}],guestCases:[eligible,make('CURRENT','123-2'),{...make('HUMAN','123-3'),lifecycleVersion:1},make('HELD','123-4','room-2')],cashRequests:[{id:'keep-finance',status:'APPROVED'}]});
 await document(db,'canonical:'+PROPERTY+':pms-today',{propertyId:PROPERTY,domain:'pms-today',syncedAt:new Date().toISOString(),data:{date:day,asOf:new Date().toISOString(),property:{id:PROPERTY},counts:{housekeepingAvailable:true},inHouse:[{reservationID:'CURRENT',status:'checked_in'}],housekeeping:[1,2,3,4].map(n=>({roomID:'123-'+n,roomName:(n===4?'2':'1')+' - bed '+n,roomOccupied:true,roomBlocked:false,occupancyState:'OCCUPIED'}))}});
 await requirement(db,501,{source:'GUEST',source_ref:caseId,subject_type:'GUEST_CASE',subject_id:caseId,guest_case_id:caseId,policy_json:{source:'PUBLISHED_STANDARD',standardId:'std-frontdesk-room-move-turnover'}},false);
 await seedCapacity(db,1);await seedCapacity(db,2);await seedCapacity(db,3,{latestSignal:{date:'2099-11-20'},sourceActive:true});
});
it('records both classes atomically with one receipt while preserving every original row, case fact, reference, hold, archive and financial field',async()=>{
 const beforeHouse=await read('house'),beforeRequirements=await rows('houseos_requirements'),beforeLedger=await read('capacity-control-ledger-v1'),beforeEvents=await rows('houseos_operational_events');
 const p=await preview();expect(p).toMatchObject({available:true,complete:true,eligible:3,classes:{capacity:{eligible:2,candidates:3},roomMoves:{eligible:1,candidates:4,affectedUnits:1}}});
 const request=randomUUID(),receipt=await action(p.token,request);expect(receipt).toMatchObject({requestId:request,retired:3,classes:{capacity:{retired:2},roomMoves:{retired:1,unitCount:1,requirementCount:1}}});
 expect(await rows('houseos_requirements')).toEqual(beforeRequirements);expect(await read('capacity-control-ledger-v1')).toEqual(beforeLedger);
 const after=await read('house');const restored={...after,guestCases:after.guestCases.map((g:any)=>{const {commissioningDisposition:_,...raw}=g;return raw;})};expect(restored).toEqual(beforeHouse);
 expect(after.guestCases.filter((g:any)=>g.commissioningDisposition)).toHaveLength(1);expect(after.guestCases[0].commissioningDisposition).toMatchObject({kind:'DEVELOPMENT_HISTORY',requestId:request,sourceDate:caseId.slice(-10),caseVersion:0,originalStatus:'OPEN',unitId:'123-1',reservationID:'PAST',requirementIds:[id(501)],physicalReadiness:'UNCONFIRMED'});
 expect((await rows('houseos_operational_events')).filter((e:any)=>e.event_type!=='COMMISSIONING_HISTORY')).toEqual(beforeEvents);expect((await preview()).eligible).toBe(0);
 expect((await action(p.token,request)).replayed).toBe(true);expect((await rows('houseos_operational_events')).filter((e:any)=>e.event_type==='COMMISSIONING_HISTORY')).toHaveLength(1);
});
it('preserves canonical disposition metadata through unchanged legacy saves and rejects caller addition, alteration and case deletion',async()=>{
 const p=await preview();await action(p.token);const canonical=await read('house');await document(db,'house',canonical,3);const legacy=structuredClone(canonical);delete legacy.guestCases[0].commissioningDisposition;legacy.operatorNote='Legitimate unrelated synthetic edit';
 await document(db,'house',legacy,3);expect((await read('house')).guestCases[0].commissioningDisposition).toEqual(canonical.guestCases[0].commissioningDisposition);
 const altered=structuredClone(canonical);altered.guestCases[0].commissioningDisposition.reason='Forged reason';await expect(document(db,'house',altered,4)).rejects.toThrow(/immutable/);
 const added=structuredClone(canonical);added.guestCases[1].commissioningDisposition=structuredClone(added.guestCases[0].commissioningDisposition);await expect(document(db,'house',added,4)).rejects.toThrow(/atomic Owner receipt/);
 const missing=structuredClone(canonical);missing.guestCases.shift();await expect(document(db,'house',missing,4)).rejects.toThrow(/must be retained/);
 expect((await read('house')).operatorNote).toBe('Legitimate unrelated synthetic edit');
});
it('denies a malformed receipt identity without changing original cases or recording a receipt',async()=>{
 const original=await read('house'),forged=structuredClone(original),fingerprint=(await db.query<any>('select md5($1::jsonb::text) value',[JSON.stringify(original.guestCases[0])])).rows[0].value;
 forged.guestCases[0].commissioningDisposition={requestId:'not-a-uuid',propertyId:PROPERTY,originalCaseFingerprint:fingerprint};
 await expect(document(db,'house',forged,2)).rejects.toThrow(/atomic Owner receipt/);expect(await read('house')).toEqual(original);expect((await rows('houseos_operational_events')).some((e:any)=>e.event_type==='COMMISSIONING_HISTORY')).toBe(false);
});
it.each(['source','case','work','human-event','expired'])('rejects %s changes after preview without partially retiring either class',async change=>{
 const p=await preview(),beforeLifecycle=await read('requirement-lifecycle-v1');
 if(change==='source')await db.exec("update houseos_shared_documents set revision=revision+1 where scope like 'canonical:%:pms-today'");
 if(change==='case'){const h=await read('house');h.guestCases[0].detail='New evidence';await document(db,'house',h,2);}
 if(change==='work')await db.query('update houseos_requirements set evidence_ids=$1::jsonb where id=$2',[JSON.stringify(['Human proof']),id(501)]);
 if(change==='human-event')await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,payload_json) values($1,now(),$2,'GUEST_CARE_STARTED','GUEST_RECOVERY','GUEST_CASE',$3,'Synthetic Owner','{}')",[randomUUID(),PROPERTY,caseId]);
 if(change==='expired')await db.exec("update houseos_shared_documents set state_json=jsonb_set(state_json,'{syncedAt}',to_jsonb((statement_timestamp()-interval '6 minutes')::text)) where scope like 'canonical:%:pms-today'");
 expect(await action(p.token)).toMatchObject({conflict:true});expect(await read('requirement-lifecycle-v1')).toEqual(beforeLifecycle);expect((await read('house')).guestCases.some((g:any)=>g.commissioningDisposition)).toBe(false);expect((await rows('houseos_operational_events')).some((e:any)=>e.event_type==='COMMISSIONING_HISTORY')).toBe(false);
});
it('rolls back the capacity disposition and audit too if writing the case fails',async()=>{
 const p=await preview(),beforeHouse=await read('house'),beforeLifecycle=await read('requirement-lifecycle-v1');
 await db.exec("create function fail_case_disposition() returns trigger language plpgsql as $$begin if new.scope='house' then raise exception 'Synthetic case write failure';end if;return new;end$$;create trigger fail_case_disposition before update on houseos_shared_documents for each row execute function fail_case_disposition();");
 try{await expect(action(p.token)).rejects.toThrow(/Synthetic case write failure/);expect(await read('house')).toEqual(beforeHouse);expect(await read('requirement-lifecycle-v1')).toEqual(beforeLifecycle);expect((await rows('houseos_operational_events')).some((e:any)=>e.event_type==='COMMISSIONING_HISTORY')).toBe(false);}finally{await db.exec('drop trigger fail_case_disposition on houseos_shared_documents;drop function fail_case_disposition();');}
});
it('does not treat missing or malformed saved PMS as an empty successful scope',async()=>{
 await db.exec("delete from houseos_shared_documents where scope like 'canonical:%:pms-today'");const p=await preview();expect(p).toMatchObject({available:false,complete:false});expect(p).not.toHaveProperty('eligible');
});
it('preserves human events linked only by sourceRef, without a matching entity type/id or Requirement',async()=>{
 await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,payload_json) values($1,now(),$2,'GUEST_CARE_NOTE','GUEST_RECOVERY',$3,'HOUSE','unrelated-entity','Synthetic Owner','{}')",[randomUUID(),PROPERTY,caseId]);
 const p=await preview();expect(p.classes.roomMoves.eligible).toBe(0);expect(p.classes.roomMoves.exclusions.HUMAN_OR_SAFETY).toBeGreaterThan(0);expect(p.classes.capacity.eligible).toBe(2);
});
