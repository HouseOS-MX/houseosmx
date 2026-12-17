import {TURNOVER_ACCEPTANCE_CRITERIA,createTurnoverAcceptanceRecord} from '@/domain/turnover-acceptance';

import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
const m=vi.hoisted(()=>({user:{id:'synthetic',userCode:'81',role:'Reception',displayName:'Synthetic',active:true},profile:null as AccessProfile|null,house:null as any,tools:null as any,work:{} as any,queue:{} as any,today:{} as any,requirements:[] as any[],reads:vi.fn(),fields:vi.fn(),operations:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>m.profile}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsContext:async()=>{m.operations();return{queue:structuredClone(m.queue),today:structuredClone(m.today)}}}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>m.user,getSharedDocument:async(scope:string)=>{m.reads(scope);if(scope!=='housekeeping-2026-12-01')throw Error('Unexpected full source read');return{scope,revision:1,state:structuredClone(m.work)}},readSharedDocumentFields:async(scope:string,fields:string[])=>{m.fields(scope,fields);const state=scope==='house'?m.house:m.tools;return state?{revision:1,state:structuredClone(state)}:null}}));
vi.mock('@/server/binding-store',()=>({listRequirementsBySourceRefs:async()=>structuredClone(m.requirements)}));
import {GET} from '@/app/api/housekeeping/room-map/route';
import {displayCanonicalMapUnit} from '@/domain/turnover-unit-map';
const property='8335835769864192',at='2026-12-01T19:29:30Z';
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(at));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);m.profile={id:'map-only',label:'Map only',mode:'USER',permissions:['HOUSE_MAP_VIEW'],properties:[property]};m.house={operatingDate:'2026-12-01',guestCases:[],rooms:{},roomControls:{}};m.tools={maintenanceTickets:[]};m.work={};const item={id:'synthetic-work',kind:'TURNOVER',ownerFunction:'Cleaning',reservationID:'PRIVATE_RESERVATION_NOT_FOR_MAP',guestName:'PRIVATE_GUEST_NOT_FOR_MAP',roomID:'syn-2',roomName:'2 - bed 1',houseRoomId:'room-2',mappingConfidence:'EXACT_LABEL',readinessReason:'DEPARTURE',workReleased:true,releaseState:'RELEASED',roomOccupied:false,roomBlocked:false,priority:'STANDARD',units:1,dueAt:'2026-12-01T20:00:00Z'};m.queue={ok:true,date:'2026-12-01',asOf:at,property:{id:property,name:'Apapacho'},sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[item],arrivalReadiness:[],turnoverTraining:{propertyId:property,enabled:true,available:true,revision:0}};m.today={data:{property:{id:property},housekeeping:[{roomID:'syn-2',roomName:'2 - bed 1',roomOccupied:false,roomCondition:'dirty',roomBlocked:false}]}};m.requirements=[{id:'synthetic-requirement',source:'CLOUDBEDS',sourceRef:'synthetic-work',status:'OPEN',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}}]});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
it('reads exact calendar work overnight without treating an old House day as current after 07:00',async()=>{
 m.house.operatingDate='2026-11-30';
 m.today.data.date=m.queue.date;
 const read=async(time:string)=>{
  m.today.data.asOf=m.queue.asOf='2026-12-01T'+time+'Z';
  vi.setSystemTime(new Date(m.queue.asOf));
  return (await GET()).json();
 };
 expect((await read('06:00:01')).current).toBe(true);
 expect((await read('12:59:59')).current).toBe(true);
 m.today.data.date='2026-11-30';
 expect((await read('12:59:59')).current).toBe(false);
 m.today.data.date=m.queue.date;
 expect((await read('13:00:00')).current).toBe(false);
});
it('map-only permission receives narrow physical aggregate, original clock and no guest/reservation/actor data; no full House/Tools read',async()=>{const response=await GET();expect(response.status).toBe(200);const data=await response.json();expect(data.current).toBe(true);expect(data.asOf).toBe(at);expect(data.rooms).toHaveLength(27);expect(data.units[0]).toMatchObject({status:'INSPECTION_DUE',label:'Awaiting inspection'});expect(JSON.stringify(data)).not.toMatch(/PRIVATE_|reservationID|guestName|updatedBy/);expect(m.fields.mock.calls).toEqual([['house',['operatingDate','guestCases','roomControls','rooms']],['tools',['maintenanceTickets']]]);expect(m.reads).toHaveBeenCalledTimes(1);const after=displayCanonicalMapUnit(data.units[0],Date.parse('2026-12-01T19:30:00Z'),at);expect(after.status).toBe('INSPECTION_DUE');expect(data.asOf).toBe(at)});
it.each(['missing-house','missing-maintenance','wrong-date','stale','unknown-governance','occupied','hold','rejected'] as const)('preserves %s without inventing inspection/Ready',async kind=>{if(kind==='missing-house')m.house=null;if(kind==='missing-maintenance')m.tools=null;if(kind==='wrong-date')m.house.operatingDate='2026-11-30';if(kind==='stale')m.queue.asOf='2026-12-01T19:20:00Z';if(kind==='unknown-governance')m.requirements=[];if(kind==='occupied'){m.today.data.housekeeping[0].roomOccupied=true;m.queue.turnover[0].roomOccupied=true}if(kind==='hold')m.house.roomControls={'room-2':{status:'SPECIAL_HOLD'}};if(kind==='rejected')m.work={'synthetic-work':{status:'REJECTED',evidence:[],rejectionReason:'Still dirty'}};const data=await(await GET()).json();expect(data.units[0].status).not.toBe('READY');expect(displayCanonicalMapUnit(data.units[0],Date.parse('2026-12-01T19:30:00Z'),data.asOf).status).not.toBe('INSPECTION_DUE');if(kind==='hold')expect(data.units[0].status).toBe('BLOCKED');if(kind==='rejected')expect(data.units[0].label).toMatch(/rework/)});
it.each(['permissions','property'])('denied %s performs no source reads',async kind=>{if(kind==='permissions')m.profile!.permissions=[];else m.profile!.properties=['wrong'];expect((await GET()).status).toBe(403);expect(m.operations).not.toHaveBeenCalled();expect(m.reads).not.toHaveBeenCalled();expect(m.fields).not.toHaveBeenCalled()});

it.each([0,30000,30001,60000,300000,300001])('saved verification is not a new inspection at original source age %ims',async age=>{
 vi.setSystemTime(new Date('2026-12-01T19:31:00Z'));m.queue.asOf=new Date(Date.now()-age).toISOString();m.requirements[0].status='VERIFIED';
 m.work={'synthetic-work':{status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedAt:m.queue.asOf,acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',m.queue.asOf)}};
 const before=JSON.stringify(m.work),data=await(await GET()).json();expect(data.units[0].status).toBe(age<=300000?'READY':'UNKNOWN');expect(data.units[0].training).toBeUndefined();expect(data.rooms[1].readinessLabel).not.toContain('awaiting inspection');expect(JSON.stringify(m.work)).toBe(before);
});
it.each([false,true])('ignores superseded same-source Requirements independently of order (%s)',async oldFirst=>{
 vi.setSystemTime(new Date('2026-12-01T19:31:00Z'));const current={...m.requirements[0],status:'VERIFIED'},old={...current,id:'old',status:'SUPERSEDED'};m.requirements=oldFirst?[old,current]:[current,old];
 m.work={'synthetic-work':{status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',at)}};
 const data=await(await GET()).json();expect(data.units[0].status).toBe('READY');expect(data.units[0].training).toBeUndefined();expect(data.rooms[1].readiness).toBe('READY');
});
it('missing current Requirement proof qualifies the saved result without creating training work',async()=>{
 vi.setSystemTime(new Date('2026-12-01T19:31:00Z'));m.requirements=[];m.work={'synthetic-work':{status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',at)}};
 const data=await(await GET()).json();expect(data.units[0].status).toBe('UNKNOWN');expect(data.units[0].training).toBeUndefined();expect(data.rooms[1].readinessLabel).not.toContain('awaiting inspection');expect(m.work['synthetic-work'].status).toBe('VERIFIED');
});
it('keeps individual verified beds alongside occupied and held beds after repeated reads without a room-wide Ready claim',async()=>{
 vi.setSystemTime(new Date('2026-12-01T19:31:00Z'));m.requirements[0].status='VERIFIED';
 m.work={'synthetic-work':{status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',at)}};
 m.today.data.housekeeping.push({...m.today.data.housekeeping[0],roomID:'occupied-neighbour',roomName:'2 - bed 2',roomOccupied:true}, {...m.today.data.housekeeping[0],roomID:'held-neighbour',roomName:'2 - bed 3',roomBlocked:true});
 const before=JSON.stringify(m.work);
 for(let i=0;i<3;i++){const data=await(await GET()).json();expect(data.units.map((u:any)=>u.status)).toEqual(['READY','OCCUPIED','BLOCKED']);expect(data.rooms[1].status).toBe('BLOCKED');expect(data.rooms[1].readiness).not.toBe('READY');expect(data.units[0].training).toBeUndefined();}
 expect(JSON.stringify(m.work)).toBe(before);
});
it('recognizes only a recent genuine work/Requirement gap and recovers at the same work revision',async()=>{
 vi.setSystemTime(new Date('2026-12-01T19:31:00Z'));const stamp=new Date().toISOString();
 m.work={'synthetic-work':{status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',stamp)}};
 const before=JSON.stringify(m.work),pending=await(await GET()).json();
 expect(pending.verificationPending).toBe(true);expect(pending.units[0].status).toBe('UNKNOWN');expect(pending.units[0].training).toBeUndefined();
 m.requirements[0].status='VERIFIED';const complete=await(await GET()).json();
 expect(complete.workRevision).toBe(pending.workRevision);expect(complete.verificationPending).toBeUndefined();expect(complete.units[0].status).toBe('READY');expect(complete.asOf).toBe(pending.asOf);expect(JSON.stringify(m.work)).toBe(before);
});
it.each(['old','missing-link','held','occupied','expired-source','missing-house'] as const)('does not retry the map for %s evidence',async kind=>{
 vi.setSystemTime(new Date('2026-12-01T19:31:00Z'));const stamp=new Date(Date.now()-(kind==='old'?30001:0)).toISOString();
 m.work={'synthetic-work':{status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',stamp)}};
 if(kind==='missing-link')m.requirements=[];if(kind==='held')m.house.roomControls={'room-2':{status:'SPECIAL_HOLD'}};if(kind==='occupied')m.queue.turnover[0].roomOccupied=true;if(kind==='expired-source')m.queue.asOf='2026-12-01T19:20:00Z';if(kind==='missing-house')m.house=null;
 const data=await(await GET()).json();expect(data.verificationPending).toBeUndefined();expect(data.units[0].status).not.toBe('READY');
});

it.each(['later-room-move','occupied','hold','late-checkout','different-work'] as const)('does not reuse a saved verification after %s',async kind=>{
 vi.setSystemTime(new Date('2026-12-01T19:31:00Z'));m.requirements[0].status='VERIFIED';m.work={'synthetic-work':{status:'VERIFIED',evidence:[],updatedAt:at,acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',at)}};const before=JSON.stringify(m.work);
 if(kind==='later-room-move'){m.queue.turnover[0].readinessReason='ROOM_MOVE';m.queue.turnover[0].assignmentChangedAt='2026-12-01T19:30:00Z';}
 if(kind==='occupied'){m.queue.turnover[0].roomOccupied=true;m.today.data.housekeeping[0].roomOccupied=true;}
 if(kind==='hold')m.house.roomControls={'room-2':{status:'SPECIAL_HOLD'}};
 if(kind==='late-checkout')m.queue.turnover[0].workReleased=false;
 if(kind==='different-work'){m.queue.turnover[0].id='new-demand';m.requirements[0].sourceRef='new-demand';}
 const data=await(await GET()).json();expect(data.units[0].status).not.toBe('READY');expect(JSON.stringify(m.work)).toBe(before);
});
