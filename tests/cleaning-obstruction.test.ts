import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({docs:{} as Record<string,any>,source:null as any,item:null as any,requirement:null as any,originalRequirement:null as any,reorder:false,attribute:false,failHouse:false,advanceAfterReset:false,events:[] as any[]}));
vi.mock('@/server/binding-store',()=>({appendOperationalEvent:vi.fn(async(e:any)=>{m.events.push(e);return e;}),listOperationalEvents:vi.fn(async()=>m.events),getRequirementById:vi.fn(async()=>m.originalRequirement||m.requirement)}));
vi.mock('@/server/house-store',()=>({getSharedDocument:vi.fn(async(s:string)=>{const reorder=(v:any):any=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).reverse().map(([k,x])=>[k,reorder(x)])):v;const value=structuredClone(m.docs[s]||null);return m.reorder?reorder(value):value;}),saveSharedDocument:vi.fn(async(s:string,state:any,rev:number,actor:string)=>{
 if(s==='house'&&m.failHouse&&m.docs['housekeeping-2026-11-11'].revision>4)return{ok:false};const old=m.docs[s];if((old?.revision||0)!==rev)return{ok:false};
 if(m.attribute&&s==='house')state={...state,guestCases:state.guestCases.map((g:any)=>({...g,humanAttribution:{updated:{actorName:actor}}}))};
 const document={scope:s,state:structuredClone(state),revision:rev+1,updatedBy:actor,updatedAt:'2026-11-11T16:00:00Z'};m.docs[s]=document;
 if(s.startsWith('housekeeping-')&&m.advanceAfterReset)m.source.data.inHouse=[{status:'checked_in',assignedRooms:[{roomID:'unit-1'}]}];
 return{ok:true,document:structuredClone(document)};
})}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:vi.fn(async()=>structuredClone(m.source))}));
vi.mock('@/server/cloudbeds-operations',()=>({buildCloudbedsOperationsQueue:vi.fn(()=>({date:m.source?.data.date||'2026-11-11',asOf:'2026-11-11T16:00:00Z',housekeepingAvailable:true,turnover:m.item?[m.item]:[],arrivalReadiness:[],counts:{turnoverItems:m.item?1:0}}))}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:vi.fn(async()=>({moves:[]}))}));
vi.mock('@/server/requirement-lifecycle-store',()=>({listRequirementLifecycleControls:vi.fn(async()=>({}))}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:vi.fn(async()=>({sourceEstablished:true,current:[m.requirement],controls:{},retainedRequirements:[m.requirement]}))}));
import {actOnCleaningObstruction,type ObstructionCommand} from '@/server/cleaning-obstruction';
import {cleaningObstructionViews,workAfterCleaningClearance} from '@/domain/cleaning-obstruction';
import {openBedBlockUnitIds,activeBedDiscrepancies} from '@/domain/front-desk-controls';
import {projectHouseState,prepareHouseStateForWrite,mergeAuthorizedHouseState} from '@/server/shared-state-policy';
const owner={id:'owner',label:'Owner',mode:'MASTER',permissions:'ALL',properties:'ALL'} as const;
const user={id:'u1',displayName:'Synthetic Cleaner',userCode:'99'} as any;
const command=(patch:Partial<ObstructionCommand>={}):ObstructionCommand=>({action:'REPORT',date:'2026-11-11',workId:'work-1',operationId:'report-1',reason:'GUEST_BELONGINGS',note:'Bag remains on bed',...patch});
beforeEach(()=>{
 m.reorder=false;m.attribute=false;m.failHouse=false;m.advanceAfterReset=false;m.events=[];m.originalRequirement=null;
 m.item={id:'work-1',kind:'TURNOVER',ownerFunction:'Cleaning',units:1,reservationID:'res-1',roomID:'unit-1',houseRoomId:'room-24',houseRoomNumber:24,bedNumber:5,mappingConfidence:'EXACT_ID',roomOccupied:false,roomBlocked:false,workReleased:true};
 m.requirement={id:'REQ-1',propertyId:'8335835769864192',source:'CLOUDBEDS',sourceRef:'work-1',status:'OPEN',policy:{}};
 m.source={data:{property:{id:'8335835769864192'},date:'2026-11-11',counts:{housekeepingAvailable:true},housekeeping:[{roomID:'unit-1',roomName:'24 - bed 5',roomOccupied:false,roomBlocked:false}],inHouse:[]},sync:{ageMs:1000,freshness:'LIVE'}};
 m.docs={house:{scope:'house',revision:10,state:{operatingDate:'2026-11-11',guestCases:[],rooms:{},tasks:[],payments:[{amount:9000}],cashSources:{BAR:3000}}},tools:{revision:3,state:{people:[]}},'housekeeping-2026-11-11':{revision:4,state:{'work-1':{status:'IN_PROGRESS',evidence:[{id:'existing',name:'Existing photo'}],updatedAt:'2026-11-11T15:00:00Z'}}}};
});
const act=async(c=command(),profile:any=owner)=>{const r=await actOnCleaningObstruction(c,user,profile);return{status:r.status,body:await r.json()};};
async function report(){const r=await act();expect(r.status).toBe(200);return r.body.obstruction;}
const clear=(o:any,patch:Partial<ObstructionCommand>={})=>command({action:'CLEAR',caseId:o.id,expectedVersion:o.version,operationId:'clear-1',note:'Investigated; belongings removed and physical bed vacant',...patch});
it('reports one exact physical hold without changing work, evidence, occupancy or READY',async()=>{
 const work=structuredClone(m.docs['housekeeping-2026-11-11']);const o=await report();
 expect(o).toMatchObject({workId:'work-1',requirementId:'REQ-1',unitId:'unit-1',status:'OPEN'});expect(openBedBlockUnitIds(m.docs.house.state.guestCases).has('unit-1')).toBe(true);
 expect(m.docs['housekeeping-2026-11-11']).toEqual(work);expect(m.docs.house.state.rooms).toEqual({});expect(activeBedDiscrepancies(m.docs.house.state.guestCases)).toHaveLength(0);
});
it('deduplicates active reports and exact lost-response retries without overwriting notes',async()=>{
 await report();const rev=m.docs.house.revision;const retry=await act();expect(retry.body.duplicate).toBe(true);expect(m.docs.house.revision).toBe(rev);
 const other=await act(command({operationId:'report-2',note:'Different observation'}));expect(other.body.duplicate).toBe(true);expect(m.docs.house.state.guestCases).toHaveLength(1);expect(other.body.obstruction.note).toBe('Bag remains on bed');
 expect((await act(command({note:'Changed lost request'}))).status).toBe(409);
});
it('clears only the linked hold; preserves evidence and independent blocks; resets to OPEN requiring new normal work',async()=>{
 const o=await report();m.docs.house.state.guestCases.push({id:'independent',status:'OPEN',blockedUnitIds:['unit-1']});
 const r=await act(clear(o));expect(r.status).toBe(200);expect(r.body.obstruction.status).toBe('CLEARED');expect(openBedBlockUnitIds(m.docs.house.state.guestCases).has('unit-1')).toBe(true);
 expect(m.docs['housekeeping-2026-11-11'].state['work-1']).toMatchObject({status:'OPEN',evidence:[{id:'existing',name:'Existing photo'}]});expect(m.docs.house.state.rooms).toEqual({});
 const rev=m.docs.house.revision;expect((await act(clear(o))).body.duplicate).toBe(true);expect(m.docs.house.revision).toBe(rev);
});
it('new genuine obstruction after clearance has a new identity and retains the original history',async()=>{const o=await report();await act(clear(o));const r=await act(command({operationId:'report-new'}));expect(r.status).toBe(200);expect(r.body.obstruction.id).not.toBe(o.id);expect(m.docs.house.state.guestCases).toHaveLength(2);expect(m.docs.house.state.guestCases.filter((x:any)=>x.status!=='RESOLVED')).toHaveLength(1);expect(cleaningObstructionViews(m.docs.house.state.guestCases)).toHaveLength(2);});
it.each(['occupied','blocked','held','conflicting','stale','unavailable','partial','wrong-property','wrong-unit'])('denies clearance for %s evidence without removing the hold',async(kind)=>{
 const o=await report();
 if(kind==='occupied')m.source.data.housekeeping[0].roomOccupied=true;
 if(kind==='blocked')m.source.data.housekeeping[0].roomBlocked=true;
 if(kind==='held')m.item.workReleased=false;
 if(kind==='conflicting')m.source.data.inHouse=[{status:'checked_in',assignedRooms:[{roomID:'unit-1'}]}];
 if(kind==='stale')m.source.sync.ageMs=300001;
 if(kind==='unavailable')m.source=null;
 if(kind==='partial')m.source.data.counts.housekeepingAvailable=false;
 if(kind==='wrong-property')m.source.data.property.id='other';
 if(kind==='wrong-unit')m.source.data.housekeeping[0].roomID='other';
 expect((await act(clear(o))).status).toBe(409);expect(m.docs.house.state.guestCases[0].status).toBe('OPEN');
});
it('rechecks physical occupancy after the conservative work reset',async()=>{const o=await report();m.advanceAfterReset=true;const r=await act(clear(o));expect(r.status).toBe(409);expect(r.body.committed).toBe(true);expect(m.docs.house.state.guestCases[0].status).toBe('OPEN');});
it('reports partial clearance honestly on House conflict and does not automatically replay',async()=>{const o=await report();m.failHouse=true;const r=await act(clear(o));expect(r.status).toBe(409);expect(r.body.committed).toBe(true);expect(m.docs.house.state.guestCases[0].status).toBe('OPEN');expect(m.docs['housekeeping-2026-11-11'].state['work-1'].status).toBe('OPEN');});
it('denies missing action/property authority and other-person assignments',async()=>{
 const cleaner={id:'c',label:'Cleaner',mode:'ROLE',permissions:['CLEANING_START','HOUSEKEEPING_VIEW'],properties:['8335835769864192']};
 expect((await act(command(),{...cleaner,properties:['other']})).status).toBe(403);
 m.requirement.assignedPersonId='other-person';expect((await act(command(),cleaner)).status).toBe(403);
 m.requirement.assignedPersonId=undefined;const o=await report();expect((await act(clear(o),cleaner)).status).toBe(403);
});
it('projects only obstruction work information to Cleaning; generic writes cannot forge or remove its case',async()=>{
 await report();const p:any={id:'c',mode:'ROLE',permissions:['HOUSEKEEPING_VIEW','SHIFT_EXECUTION'],properties:['8335835769864192']};const read:any=projectHouseState(m.docs.house.state,p);
 expect(read.cleaningObstructions).toHaveLength(1);expect(read).not.toHaveProperty('guestCases');expect(read).not.toHaveProperty('payments');expect(read).not.toHaveProperty('cashSources');
 expect(JSON.stringify(read.cleaningObstructions)).not.toMatch(/res-1|reservationID|guestName|9000/);
 expect(prepareHouseStateForWrite(read,p)).not.toHaveProperty('cleaningObstructions');expect(prepareHouseStateForWrite(read,owner)).not.toHaveProperty('cleaningObstructions');
 expect(mergeAuthorizedHouseState(m.docs.house.state,{...m.docs.house.state,guestCases:[]},owner).deniedKeys).toContain('guestCases');
});
it('records attributed audit against the original Requirement/work/unit and does not duplicate on replay',async()=>{const o=await report();await act();expect(m.events).toHaveLength(1);expect(m.events[0]).toMatchObject({requirementId:'REQ-1',sourceRef:'work-1',entityId:o.id,eventType:'TURNOVER_OBSTRUCTION_REPORTED',actor:'Synthetic Cleaner',payload:{unitId:'unit-1',operatingDate:'2026-11-11'}});await act(clear(o));expect(m.events).toHaveLength(2);expect(m.events[1]).toMatchObject({requirementId:'REQ-1',eventType:'TURNOVER_OBSTRUCTION_CLEARED'});});
it('does not create another generic guest Requirement for the linked physical obstruction',async()=>{await report();const {guestCandidates}=await import('@/server/requirement-engine');expect(guestCandidates(m.docs.house.state.guestCases[0],{})).toEqual([]);});
it('preserves original raw evidence and unrelated legacy work exactly during clearance',async()=>{m.docs['housekeeping-2026-11-11'].state.other={status:'OPEN',evidence:['Legacy photo'],extraRetained:'history'};m.docs['housekeeping-2026-11-11'].state['work-1'].evidence=['Legacy original'];const original=structuredClone(m.docs['housekeeping-2026-11-11'].state);const o=await report();expect((await act(clear(o))).status).toBe(200);expect(m.docs['housekeeping-2026-11-11'].state.other).toEqual(original.other);expect(m.docs['housekeeping-2026-11-11'].state['work-1'].evidence).toEqual(original['work-1'].evidence);});
it('retains old verification metadata in durable investigation history even if later source confirmation fails',async()=>{const o=await report();m.docs['housekeeping-2026-11-11'].state['work-1'].status='SUBMITTED';m.advanceAfterReset=true;expect((await act(clear(o))).status).toBe(409);const history=m.docs.house.state.guestCases[0].cleaningObstruction.history;expect(history.at(-1)).toMatchObject({action:'CLEAR_STARTED',workBeforeClear:{status:'SUBMITTED'}});expect(m.docs.house.state.guestCases[0].status).toBe('OPEN');});
it('safely clears a carried physical hold using the new day exact-unit turnover, without reopening the old Requirement or reviving successor acceptance',async()=>{
 const o=await report();m.originalRequirement={...m.requirement,status:'SUPERSEDED'};m.requirement={...m.requirement,id:'REQ-2',sourceRef:'work-2'};m.item={...m.item,id:'work-2'};m.source.data.date='2026-11-12';m.docs.house.state.operatingDate='2026-11-12';m.docs['housekeeping-2026-11-12']={revision:1,state:{'work-2':{status:'VERIFIED',verifier:'Earlier verifier',acceptance:{retainedOriginal:'prior physical checks'},evidence:['Successor original evidence']}}};
 const r=await act(clear(o));expect(r.status).toBe(200);expect(m.originalRequirement.status).toBe('SUPERSEDED');expect(m.docs['housekeeping-2026-11-12'].state['work-2']).toMatchObject({status:'OPEN',evidence:['Successor original evidence']});expect(m.docs['housekeeping-2026-11-12'].state['work-2'].acceptance).toBeUndefined();const c=m.docs.house.state.guestCases[0];expect(c.cleaningObstruction).toMatchObject({workId:'work-1',operatingDate:'2026-11-11',requirementId:'REQ-1'});expect(c.cleaningObstruction.history.at(-1).workBeforeClear.currentCycle.metadata.acceptance).toEqual({retainedOriginal:'prior physical checks'});expect(c.cleaningObstruction.history.at(-1).sourceProof).toMatchObject({date:'2026-11-12',currentWorkId:'work-2'});expect(m.events.at(-1)).toMatchObject({requirementId:'REQ-1',sourceRef:'work-1'});
});
it('allows authorized clearance of a hold on a vacant unit despite the unused Apapacho DND flag',async()=>{
 const o=await report();
 m.source.data.date='2026-11-12';
 m.docs.house.state.operatingDate='2026-11-12';
 m.item=null;
 m.source.data.housekeeping[0].doNotDisturb=true;
 expect((await act(clear(o))).status).toBe(200);
 expect(m.docs.house.state.guestCases[0].status).toBe('RESOLVED');
 expect(m.source.data.housekeeping[0].doNotDisturb).toBe(true);
});
it('clears yesterday’s mapped hold from today’s complete vacant physical row with no new turnover or Requirement',async()=>{const o=await report();m.source.data.date='2026-11-12';m.docs.house.state.operatingDate='2026-11-12';m.item=null;m.originalRequirement={...m.requirement,status:'SUPERSEDED'};const r=await act(clear(o));expect(r.status).toBe(200);expect(m.docs.house.state.guestCases[0].status).toBe('RESOLVED');expect(m.docs['housekeeping-2026-11-12']).toBeUndefined();expect(m.originalRequirement.status).toBe('SUPERSEDED');expect(m.events.at(-1).requirementId).toBe('REQ-1');});
it.each(['missing','ambiguous','unmapped','occupied','blocked','incomplete','refused'])('retains an overnight hold with no new turnover and %s physical evidence',async(kind)=>{const o=await report();m.source.data.date='2026-11-12';m.docs.house.state.operatingDate='2026-11-12';m.item=null;const u=m.source.data.housekeeping[0];if(kind==='missing')m.source.data.housekeeping=[];if(kind==='ambiguous')m.source.data.housekeeping.push({...u});if(kind==='unmapped')u.roomName='Unknown';if(kind==='occupied')u.roomOccupied=true;if(kind==='blocked')u.roomBlocked=true;if(kind==='incomplete')u.occupancyState='INCOMPLETE';if(kind==='refused')u.refusedService=true;const before=structuredClone(m.docs);expect((await act(clear(o))).status).toBe(409);expect(m.docs).toEqual(before);});
it('deduplicates next-day reports against the existing same-unit physical issue',async()=>{const o=await report();m.source.data.date='2026-11-12';m.docs.house.state.operatingDate='2026-11-12';m.item={...m.item,id:'work-2'};m.requirement={...m.requirement,id:'REQ-2',sourceRef:'work-2'};const r=await act(command({date:'2026-11-12',workId:'work-2',operationId:'new-day'}));expect(r.status).toBe(200);expect(r.body.duplicate).toBe(true);expect(r.body.obstruction.id).toBe(o.id);expect(m.docs.house.state.guestCases).toHaveLength(1);});



it('invalidates an existing current successor even when it is absent from the current turnover queue',async()=>{const o=await report();m.source.data.date='2026-11-12';m.docs.house.state.operatingDate='2026-11-12';m.item=null;m.docs['housekeeping-2026-11-12']={revision:1,state:{'turnover-2026-11-12-unit-1':{status:'VERIFIED',acceptance:{original:'checks'},evidence:['original']}}};expect((await act(clear(o))).status).toBe(200);expect(m.docs['housekeeping-2026-11-12'].state['turnover-2026-11-12-unit-1']).toMatchObject({status:'OPEN',evidence:['original']});expect(m.docs.house.state.guestCases[0].cleaningObstruction.history.at(-1).workBeforeClear.currentCycle.metadata.acceptance).toEqual({original:'checks'});});

it.each(['IN_PROGRESS','SUBMITTED','VERIFIED','REJECTED'] as const)('projects cached %s work from before clearance to OPEN without discarding its evidence',async status=>{const o=await report();await act(clear(o));const views=cleaningObstructionViews(m.docs.house.state.guestCases),work={'work-1':{status,evidence:[{id:'retained'}],updatedAt:'2026-11-11T15:00:00Z',verifier:'Previous',acceptance:{prior:true}}} as any;const before=structuredClone(work);const next=workAfterCleaningClearance([m.item],work,views);expect(next['work-1']).toMatchObject({status:'OPEN',evidence:work['work-1'].evidence});expect(next['work-1'].acceptance).toBeUndefined();expect(work).toEqual(before);});
it('preserves genuinely newer work after clearance and never modifies another unit',async()=>{const o=await report();await act(clear(o));const views=cleaningObstructionViews(m.docs.house.state.guestCases);const work={'work-1':{status:'VERIFIED',evidence:[],updatedAt:new Date(Date.parse(views[0].clearedAt!)+1000).toISOString()}} as any;expect(workAfterCleaningClearance([m.item],work,views)).toEqual(work);expect(workAfterCleaningClearance([{...m.item,roomID:'other'}],work,views)).toEqual(work);});

it('compares the canonical attributed prepare receipt rather than rejecting valid server attribution as a conflict',async()=>{m.attribute=true;const o=await report();const r=await act(clear(o));expect(r.status).toBe(200);expect(m.docs.house.state.guestCases[0]).toMatchObject({status:'RESOLVED',humanAttribution:{updated:{actorName:'Synthetic Cleaner'}}});});

it('accepts semantically identical canonical key-reordered readback while preserving exact case version/history checks',async()=>{m.reorder=true;m.attribute=true;const o=await report();expect((await act(clear(o))).status).toBe(200);expect(m.docs.house.state.guestCases[0].status).toBe('RESOLVED');});

it('distinguishes missing canonical cases from a confirmed empty obstruction source without exposing other House fields',()=>{expect(projectHouseState({tasks:[]},owner)).not.toHaveProperty('cleaningObstructions');expect(projectHouseState({tasks:[],guestCases:[]},owner)).toHaveProperty('cleaningObstructions',[]);});

it('returns only a bounded selected-record receipt even when canonical House exceeds eight MiB',async()=>{m.docs.house.state.auditTrail=[{record:'SYNTHETIC'.repeat(1024*1024)}];const before=m.docs.house.state.auditTrail[0].record;const r=await act();expect(r.status).toBe(200);expect(r.body).toMatchObject({ok:true,propertyId:'8335835769864192',houseRevision:11});expect(r.body).not.toHaveProperty('house');expect(Buffer.byteLength(JSON.stringify(r.body))).toBeLessThan(32768);expect(m.docs.house.state.auditTrail[0].record).toBe(before);});
it('reports committed-but-unconfirmed instead of an oversized receipt, without truncating the saved issue or replaying',async()=>{const long={...user,displayName:'SYNTHETIC'.repeat(5000)};const r=await actOnCleaningObstruction(command(),long,owner);expect(r.status).toBe(503);const body=await r.json();expect(body).toMatchObject({ok:false,committed:true});expect(body.error).toContain('safe response limit');expect(m.docs.house.state.guestCases).toHaveLength(1);expect(m.docs.house.state.guestCases[0].cleaningObstruction.history[0].actorName).toBe(long.displayName);expect(m.events).toHaveLength(1);});
