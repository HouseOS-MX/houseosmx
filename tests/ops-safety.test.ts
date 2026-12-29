import {beforeEach,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import type {GuestCase} from '@/domain/types';
import {alertKind} from '@/domain/ops-safety';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
const db=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),project:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:db.read,saveSharedDocument:db.save,readSharedDocumentFields:db.project}));
import {activeAlerts,prepareCaseAlert,raiseAlert,respond,timeline,logResponse,readIntake} from '@/server/ops-safety';
const desk={id:'night',displayName:'Test desk'},manager={id:'manager',displayName:'Test manager'};
const body=()=>({requestId:randomUUID(),kind:'Safety',roomId:'room-4'});
let rev=0,doc:unknown;
beforeEach(()=>{
 rev=0;doc=null;vi.resetAllMocks();
 db.read.mockImplementation(async()=>structuredClone(doc));
 db.project.mockImplementation(async(_scope:string,fields:string[])=>{expect(fields).toEqual(['active']);return structuredClone(doc)});
 db.save.mockImplementation(async(_scope:string,state:unknown,expected:number)=>{
  if(expected!==rev)return {ok:false};
  doc={revision:++rev,state:structuredClone(state)};return {ok:true};
 });
});
it('keeps the journal private and publishes only a fixed room label and authenticated actor',async()=>{
 expect(isAllowedSharedScope('ops-safety-8335835769864192')).toBe(false);
 const saved=await raiseAlert(desk,{...body(),roomId:'Unknown guest name',raisedBy:'fake',detail:'private'});
 expect(saved).toMatchObject({location:'Location pending',raisedBy:desk.displayName});
 expect(JSON.stringify(await activeAlerts())).not.toMatch(/Unknown guest|fake|private|actorId/);
 expect(()=>raiseAlert(desk,{...body(),kind:'private guest name'})).toThrow();
});
it('covers every mandatory trigger even if staff select No, while ordinary complaints stay quiet',()=>{
 const base={severity:'low',risk:'no',category:'Complaint'};
 expect(alertKind(base)).toBeNull();
 for(const category of ['Safety','Bed Bugs'])expect(alertKind({...base,category})).toBe(category);
 for(const level of [1,2,3,4])expect(alertKind({...base,category:'Guest Conduct & Safety',policyLevel:level})).toBe(level>=3?'Guest conduct':null);
 expect(alertKind({...base,risk:'yes'})).toBe('Safety');
 expect(alertKind({...base,risk:'unsure'})).toBe('Risk assessment');
 expect(alertKind({...base,severity:'critical'})).toBe('Critical');
});
it('requires valid clocks and distinguishes first knowledge from filing without inventing timestamps',()=>{
 const intake={risk:'no',happened:{precision:'unknown'},received:{precision:'estimated',at:'2025-01-03T19:00:00-06:00'},reportedBy:'',receivedBy:'',channel:'',firstAction:'',filedBy:'fake'};
 expect(readIntake(intake)).toEqual({...intake,filedBy:undefined,received:{precision:'estimated',at:'2025-01-04T01:00:00.000Z'}});
 expect(()=>readIntake({...intake,happened:{precision:'exact',at:'2999-12-01T10:00:00Z'}})).toThrow();
 expect(()=>readIntake({...intake,happened:{precision:'exact',at:'2025-02-01T08:00:00Z'},received:{...intake.received,precision:'exact'}})).toThrow();
});
it('prevents double alerts, spoofed links, premature resolution and overwriting a competing manager',async()=>{
 const input=body();
 const [first,retry]=await Promise.all([raiseAlert(desk,input),raiseAlert(desk,input)]);
 expect(first.id).toBe(retry.id);expect(rev).toBe(1);
 await expect(respond(manager,first.id,'resolve','A note')).rejects.toThrow(/take charge/);
 const row={id:'GI-case',roomId:'room-3',category:'Guest Conduct & Safety',conduct:{policyLevel:3},intake:{risk:'yes',alertId:first.id}} as GuestCase;
 await expect(prepareCaseAlert(row,manager,true)).rejects.toThrow(/original reporter/);
 const results=await Promise.allSettled([respond(manager,first.id,'ack',''),respond({...manager,id:'other'},first.id,'ack','')]);
 expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
 const pending=await prepareCaseAlert(row,desk,true);
 expect((await activeAlerts())[0].caseId).toBeUndefined();
 await db.save(pending.scope,pending.state,pending.expectedRevision);
 expect(await activeAlerts()).toMatchObject([{caseId:row.id,id:first.id,kind:'Guest conduct',location:'Room 03',ack:{by:manager.displayName}}]);
 await expect(respond(manager,first.id,'resolve','')).rejects.toThrow();
 await respond(manager,first.id,'resolve','Test intervention recorded.');
 expect(await activeAlerts()).toEqual([]);
 expect((await timeline(row.id)).map(e=>e.action)).toEqual(['Alert raised','Management acknowledged','Alert linked to report','Alert resolved']);
 expect(await timeline('other')).toEqual([]);
});
it('links a completed early response without paging twice, but a formal reopening is a new alert',async()=>{
 const request=body(),first=await raiseAlert(desk,request);
 await respond(manager,first.id,'ack',undefined);
 await respond(manager,first.id,'resolve','Situation safe');
 expect(await raiseAlert(desk,request)).toMatchObject({id:first.id,resolved:true});
 const row={id:'GI-case',category:'Safety',intake:{alertId:first.id}} as GuestCase;
 const link=await prepareCaseAlert(row,desk,true);
 await db.save(link.scope,link.state,link.expectedRevision);
 expect(await activeAlerts()).toEqual([]);
 expect((await timeline(row.id)).length).toBe(4);
 expect((await prepareCaseAlert(row,manager,false)).state.active[0].id).not.toBe(first.id);
});
it('persists two simultaneous incidents independently and deduplicates handovers',async()=>{
 const [a,b]=await Promise.all([raiseAlert(desk,body()),raiseAlert(desk,body())]);
 await respond(manager,b.id,'ack',undefined);
 await respond(manager,b.id,'resolve','Situation safe');
 expect(await activeAlerts()).toEqual([a]);
 const log={requestId:randomUUID(),when:{precision:'unknown'},event:'Handover',note:'Night lead took over.'};
 await logResponse(desk,'GI-1',log);
 const result=await logResponse(desk,'GI-1',log);
 expect(result).toHaveLength(1);
 expect(result[0]).toMatchObject({action:'Handover',by:desk.displayName,when:log.when});
 await expect(logResponse(desk,'GI-1',{...log,note:'Altered'})).rejects.toThrow();
 expect(JSON.stringify(await activeAlerts())).not.toContain(log.note);
});
