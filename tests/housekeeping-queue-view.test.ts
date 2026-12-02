import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {CloudbedsWorkQueue,CloudbedsWorkItem} from '@/domain/cloudbeds-work';
import {writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {dailyReadFixture} from './helpers/daily-read-fixture';
const f=vi.hoisted(()=>({queue:null as CloudbedsWorkQueue|null,allowed:true,guest:false,sourceFailed:false,physical:{status:'CURRENT',unitIds:['blocked-unit']} as CloudbedsWorkQueue['physicalBlocks']}));
vi.mock('@/server/data-access',()=>({cloudbedsWorkReadPermissions:['HOUSEKEEPING_VIEW'],authorizeDataAccess:vi.fn(async()=>f.allowed?{profile:{permissions:f.guest?['GUEST_VIEW']:[],properties:['8335835769864192']}}:{response:Response.json({error:'denied'},{status:403})}),unavailableDataResponse:()=>Response.json({error:'Unavailable'},{status:503})}));
vi.mock('@/server/cloudbeds-operations',async importOriginal=>({...await importOriginal<typeof import('@/server/cloudbeds-operations')>(),getCloudbedsOperationsQueue:vi.fn(async()=>{if(f.sourceFailed)throw Error('Isolated failure');return f.queue})}));
vi.mock('@/server/turnover-three-s',()=>({turnoverThreeSActivated:async()=>true,incompleteTurnoverGovernance:()=>({status:'INCOMPLETE',reason:'INCOMPLETE_GOVERNED_LINKAGE',issues:[{workId:'held',reason:'SOURCE_UNAVAILABLE'}]}),degradedTurnoverGovernance:()=>({status:'INCOMPLETE',reason:'SOURCE_UNAVAILABLE'})}));
vi.mock('@/server/binding-store',()=>({listRequirementsBySourceRefs:vi.fn(async()=>[])}));
vi.mock('@/server/current-physical-blocks',()=>({currentPhysicalBlocks:vi.fn(async()=>f.physical)}));
vi.mock('@/server/operating-mode',()=>({readOperatingMode:async()=>({prelaunchCalendarAdmission:true})}));
import {GET} from '@/app/api/integrations/cloudbeds/operations/route';
import {getCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {currentPhysicalBlocks} from '@/server/current-physical-blocks';
import {listRequirementsBySourceRefs} from '@/server/binding-store';
const item=(id:string,kind:CloudbedsWorkItem['kind']):CloudbedsWorkItem=>({id,kind,roomID:id,roomName:'Synthetic unit',reservationID:'synthetic-'+id,guestName:'PRIVATE-GUEST',nextGuest:'PRIVATE-NEXT',lateCheckoutNote:'PRIVATE-NOTE',evidence:'Departure PRIVATE-GUEST',outcome:'Prepare for PRIVATE-NEXT',ownerFunction:kind==='TURNOVER'?'Cleaning':'Front Desk',units:1,priority:'STANDARD',dueAt:'14:00'});
beforeEach(()=>{vi.clearAllMocks();f.allowed=true;f.guest=false;f.sourceFailed=false;f.physical={status:'CURRENT',unitIds:['blocked-unit']};f.queue={ok:true,date:'2026-11-27',asOf:'2026-11-27T17:00:00Z',sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[item('held','TURNOVER')],arrivalReadiness:[item('normal','ARRIVAL_READY'),item('unmapped','RECONCILE')],counts:{turnoverItems:1,arrivalReadinessItems:2,sameDayTurnarounds:0,unassignedArrivals:1,unassignedDepartures:0}}});
afterEach(()=>vi.unstubAllEnvs());
const request=(query='')=>new Request('https://house.synthetic/api/integrations/cloudbeds/operations'+query);
it('keeps the default full caller intact; Cleaning drops only unused normal arrival cards after authorization and redaction',async()=>{
 const original=JSON.stringify(f.queue),full=await (await GET(request())).json(),smallResponse=await GET(request('?view=housekeeping')),small=await smallResponse.json();
 expect(full.arrivalReadiness.map((r:CloudbedsWorkItem)=>r.id)).toEqual(['normal','unmapped']);expect(small.arrivalReadiness.map((r:CloudbedsWorkItem)=>r.id)).toEqual(['unmapped']);
 expect({...small,arrivalReadiness:full.arrivalReadiness}).toEqual(full);expect(small.turnover).toEqual(full.turnover);expect(small.counts).toEqual(full.counts);expect(small.asOf).toBe(f.queue!.asOf);expect(smallResponse.headers.get('cache-control')).toBe('no-store');
 for(const marker of ['PRIVATE-GUEST','PRIVATE-NEXT','PRIVATE-NOTE'])expect(JSON.stringify(small)).not.toContain(marker);
 expect(getCloudbedsOperationsQueue).toHaveBeenCalledTimes(2);expect(currentPhysicalBlocks).toHaveBeenCalledTimes(2);expect(listRequirementsBySourceRefs).toHaveBeenCalledTimes(2);expect(JSON.stringify(f.queue)).toBe(original);
});
it('preserves authorized guest details and fresh source, physical failure, governance and prelaunch evidence',async()=>{
 f.guest=true;f.physical={status:'UNAVAILABLE',unitIds:null};f.queue!.sourceFreshness='STALE';const body=await (await GET(request('?view=housekeeping'))).json();
 expect(body.turnover[0].guestName).toBe('PRIVATE-GUEST');expect(body.physicalBlocks).toEqual(f.physical);expect(body.sourceFreshness).toBe('STALE');expect(body.turnoverGovernance.status).toBe('INCOMPLETE');expect(body.prelaunchCalendarAdmission).toBe(true);
});
it('does not turn denied or failed reads into an empty successful Cleaning list',async()=>{
 f.allowed=false;expect((await GET(request('?view=housekeeping'))).status).toBe(403);expect(getCloudbedsOperationsQueue).not.toHaveBeenCalled();f.allowed=true;f.sourceFailed=true;expect((await GET(request('?view=housekeeping'))).status).toBe(503);
});
it('retains every reconciliation type, release hold and true empty queue; unknown view does not silently narrow the full contract',async()=>{
 const full=await (await GET(request('?view=other'))).json();expect(full.arrivalReadiness).toHaveLength(2);f.queue!.turnover=[];f.queue!.arrivalReadiness=[];f.queue!.counts={...f.queue!.counts,turnoverItems:0,arrivalReadinessItems:0};const small=await (await GET(request('?view=housekeeping'))).json();expect(small.turnover).toEqual([]);expect(small.arrivalReadiness).toEqual([]);expect(small.counts.turnoverItems).toBe(0);
});
it('measures smaller actual authorized initial HTTP bodies with identical source reads and all reconciliations retained',async()=>{
 f.queue=dailyReadFixture().queue;
 const full=await GET(request()),fullText=await full.text(),small=await GET(request('?view=housekeeping')),smallText=await small.text();
 const before=JSON.parse(fullText),after=JSON.parse(smallText);expect(after.turnover).toEqual(before.turnover);expect(after.arrivalReadiness).toEqual(before.arrivalReadiness.filter((i:CloudbedsWorkItem)=>i.kind==='RECONCILE'));expect({...after,arrivalReadiness:before.arrivalReadiness}).toEqual(before);
 expect(Buffer.byteLength(smallText)).toBeLessThan(Buffer.byteLength(fullText));expect(getCloudbedsOperationsQueue).toHaveBeenCalledTimes(2);expect(currentPhysicalBlocks).toHaveBeenCalledTimes(2);expect(listRequirementsBySourceRefs).toHaveBeenCalledTimes(2);
 const proof={basis:'Actual GET handlers with synthetic saved-source/authorization dependencies, no provider/network/Production traffic',beforeBytes:Buffer.byteLength(fullText),afterBytes:Buffer.byteLength(smallText),beforeGzipBytes:gzipSync(fullText).length,afterGzipBytes:gzipSync(smallText).length,turnoversBefore:before.turnover.length,turnoversAfter:after.turnover.length,reconciliationBefore:before.arrivalReadiness.filter((i:CloudbedsWorkItem)=>i.kind==='RECONCILE').length,reconciliationAfter:after.arrivalReadiness.length,sourceLoaderCallsPerOpen:1,databaseTransfer:'UNCHANGED source reads; physical database transfer not measured',operatorDeviceAcceptance:'NOT TESTED'};
 if(process.env.DAILY_INITIAL_EVIDENCE)writeFileSync(process.env.DAILY_INITIAL_EVIDENCE,JSON.stringify(proof,null,2));console.info('INITIAL_READ_BYTES '+JSON.stringify(proof));
});

it('keeps new destination identities only in the existing authorized guest read, never the Cleaning projection',async()=>{f.queue!.roomMoveDestinations=[{moveId:'synthetic-move',changedAt:'2026-11-27T16:00:00Z',reservationID:'PRIVATE-RES',guestName:'PRIVATE-DESTINATION',unitId:'100-1',label:'02 - bed 1',houseRoomId:'room-2',mappingConfirmed:true,assignmentConfirmed:true,occupancyKnown:true,sourceBlocked:false,latestVacatedAt:null}];const before=JSON.stringify(f.queue);expect((await (await GET(request())).json()).roomMoveDestinations).toBeUndefined();f.guest=true;expect((await (await GET(request())).json()).roomMoveDestinations).toEqual(f.queue!.roomMoveDestinations);const small=await (await GET(request('?view=housekeeping'))).json();expect(small.roomMoveDestinations).toBeUndefined();expect(JSON.stringify(small)).not.toContain('PRIVATE-DESTINATION');expect(JSON.stringify(f.queue)).toBe(before);});
