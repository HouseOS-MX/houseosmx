import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import * as Store from '@/server/house-store';
import * as Db from '@/server/house-db';
import {listOperationalEvents} from '@/server/binding-store';
import type {OperationalEvent} from '@/server/binding-store';
vi.mock('@/server/human-attribution-context',()=>({currentHumanAttribution:async()=>({actorUserId:'synthetic-frontdesk',actorName:'Synthetic Front Desk',actorRole:'Reception',capturedAt:'2026-11-12T16:00:00Z'}),isSystemAuthor:(v:string)=>v==='SYSTEM',captureAuthenticatedActor:(v:unknown)=>v}));
let env:NodeJS.ProcessEnv;
const actor='Synthetic Front Desk',date='2026-11-12',scope='housekeeping-'+date;
beforeAll(async()=>{
 env={...process.env};for(const key of Object.keys(process.env))if(/SUPABASE|VERCEL|HOUSEOS_REQUIRE_MANAGED_DB/.test(key))delete process.env[key];
 process.env.HOUSEOS_DB_PATH=join(mkdtempSync(join(tmpdir(),'houseos-roommove-isolated-')),'synthetic.sqlite');
 Db.saveSharedDocument('house',{operatingDate:date,guestCases:[],tasks:[{id:'original-task',evidence:['retained']}],developmentTaskArchive:[{operatingDate:'2026-11-10',tasks:[{id:'historic-task'}]}]},0,'SYSTEM');
 Db.saveSharedDocument(scope,{original:{status:'OPEN',evidence:['retained']}},0,'SYSTEM');Db.saveSharedDocument('synthetic-source',{asOf:'synthetic'},0,'SYSTEM');
 await listOperationalEvents({limit:1});
});afterAll(()=>{for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);});
const audit=():OperationalEvent=>({id:randomUUID(),occurredAt:'2026-11-12T16:00:00Z',propertyId:'8335835769864192',eventType:'ROOM_MOVE_PHYSICAL_RECONCILED',source:'HOUSE_OS',entityType:'GUEST_CASE',entityId:'synthetic-case',actor,correlationId:'synthetic-operation',payload:{meaning:'PHYSICAL_ONLY'}});
const writes=()=>[{scope:'house',state:{...(Db.getSharedDocument('house')!.state as object),syntheticPhysicalReceipt:'new'},expectedRevision:Db.getSharedDocument('house')!.revision},{scope,state:{...(Db.getSharedDocument(scope)!.state as object),current:{status:'OPEN',evidence:[]}},expectedRevision:Db.getSharedDocument(scope)!.revision},{scope:'synthetic-source',expectedRevision:Db.getSharedDocument('synthetic-source')!.revision,assertOnly:true}];
it('persists both canonical documents and audit and independently reads them back without changing archive/tasks',async()=>{
 const original=structuredClone(Db.getSharedDocument('house')!.state) as any,event=audit(),input=writes();expect((await Store.commitRoomMoveDocuments(input,actor,event)).ok).toBe(true);
 const saved=Db.getSharedDocument('house')!.state as any;expect(saved.tasks).toEqual(original.tasks);expect(saved.developmentTaskArchive).toEqual(original.developmentTaskArchive);
 expect(Db.getSharedDocument(scope)!.state).toMatchObject({original:{status:'OPEN',evidence:['retained']},current:{status:'OPEN'}});
 expect(await listOperationalEvents({entityId:'synthetic-case',limit:10})).toEqual(expect.arrayContaining([expect.objectContaining({id:event.id,actor})]));expect(Db.getSharedDocument('synthetic-source')!.revision).toBe(1);
});
it('rolls back both documents when the mandatory audit fails',async()=>{
 const before=[Db.getSharedDocument('house'),Db.getSharedDocument(scope)],db=(globalThis as any).__houseOsDb;
 db.exec("CREATE TRIGGER fail_synthetic_roommove_audit BEFORE INSERT ON houseos_operational_events WHEN NEW.event_type='ROOM_MOVE_PHYSICAL_RECONCILED' BEGIN SELECT RAISE(ABORT,'synthetic audit unavailable'); END");
 try{await expect(Store.commitRoomMoveDocuments(writes(),actor,audit())).rejects.toThrow('synthetic audit');expect([Db.getSharedDocument('house'),Db.getSharedDocument(scope)]).toEqual(before);}finally{db.exec('DROP TRIGGER fail_synthetic_roommove_audit');}
});
it.each(['source','house','work'])('denies a concurrent %s revision without partial mutation',async kind=>{
 const input=writes(),changed=kind==='source'?'synthetic-source':kind==='house'?'house':scope,prior=Db.getSharedDocument(changed)!;Db.saveSharedDocument(changed,prior.state,prior.revision,'SYSTEM');
 const before=[Db.getSharedDocument('house'),Db.getSharedDocument(scope)],events=await listOperationalEvents({entityId:'synthetic-case',limit:100});
 expect((await Store.commitRoomMoveDocuments(input,actor,audit())).ok).toBe(false);expect([Db.getSharedDocument('house'),Db.getSharedDocument(scope)]).toEqual(before);expect(await listOperationalEvents({entityId:'synthetic-case',limit:100})).toEqual(events);
});
it('rejects unrelated scopes and House writes without the required domain audit',async()=>{
 await expect(Store.commitRoomMoveDocuments([{scope:'tools',state:{},expectedRevision:0}],actor,audit())).rejects.toThrow(/bounded/);
 await expect(Store.commitRoomMoveDocuments(writes(),actor)).rejects.toThrow(/bounded/);
});
it('enforces immutable bridge metadata through the actual generic store writer',async()=>{
 const current=Db.getSharedDocument('house')!;
 await expect(Store.saveSharedDocument('house',{...(current.state as object),guestCases:[{id:'forged-case',roomMovePhysicalReconciliations:[{actorId:'fake'}]}]},current.revision,actor)).rejects.toThrow(/server-owned/);
 expect(Db.getSharedDocument('house')).toEqual(current);
});
