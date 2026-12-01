import {beforeEach,expect,it,vi} from 'vitest';
import {currentPhysicalBlocks} from '@/server/current-physical-blocks';
import {projectHouseState,mergeAuthorizedHouseState} from '@/server/shared-state-policy';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),failed:false}));
vi.mock('@/server/house-store',()=>({
 readSharedDocumentFields:async(scope:string,fields:string[])=>{if(fields.length===1)expect(fields).toEqual(scope==='tools'?['maintenanceTickets']:['guestCases']);else expect(fields).toEqual(['guestCases','operatingDate','rooms','roomControls']);if(f.failed)throw Error('Storage unavailable');return f.docs.get(scope);},
 getSharedDocumentRaw:async(scope:string)=>f.docs.get(scope),
}));
const queue={ok:true,date:'2026-11-12',asOf:'2026-11-12T16:00:00Z',turnover:[],arrivalReadiness:[],counts:{turnoverItems:0,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0}} satisfies CloudbedsWorkQueue;
const cleaner={id:'synthetic-cleaner',label:'Synthetic Cleaning',mode:'USER' as const,properties:['8335835769864192'],permissions:['HOUSEKEEPING_VIEW' as const]};
beforeEach(()=>{f.failed=false;f.docs=new Map([['house',{state:{guestCases:[{id:'PRIVATE-CASE',reservationID:'PRIVATE-RESERVATION',guest:'PRIVATE-GUEST',detail:'PRIVATE-NOTE',status:'OPEN',blockedUnitIds:['123-3']}]}}]]);});
it('provides exact physical blocks without granting Cleaning Guest visibility',async()=>{
 const runtime=projectHouseState(f.docs.get('house').state,cleaner);expect(runtime).not.toHaveProperty('guestCases');
 const projection=await currentPhysicalBlocks(queue);expect(projection).toEqual({status:'CURRENT',unitIds:['123-3']});
 for(const secret of ['PRIVATE-CASE','PRIVATE-RESERVATION','PRIVATE-GUEST','PRIVATE-NOTE','actorId'])expect(JSON.stringify(projection)).not.toContain(secret);
});
it.each(['failed','missing-house','missing-cases'])('keeps %s source unavailable rather than inventing no holds',async kind=>{
 if(kind==='failed')f.failed=true;if(kind==='missing-house')f.docs.clear();if(kind==='missing-cases')f.docs.get('house').state={};
 expect(await currentPhysicalBlocks(queue)).toEqual({status:'UNAVAILABLE',unitIds:null});
});
it('does not accept derived block projection as a generic House authority',()=>{
 const current=f.docs.get('house').state;expect(mergeAuthorizedHouseState(current,{physicalBlocks:{status:'CURRENT',unitIds:[]}},cleaner).deniedKeys).toEqual(['physicalBlocks']);
});

it('training maps retain Maintenance and recorded room holds without exposing their private contents',async()=>{const q:CloudbedsWorkQueue={...queue,date:'2026-12-01',turnoverTraining:{propertyId:'8335835769864192',enabled:true,available:true,revision:0},turnover:[{id:'one',roomID:'unit-one',houseRoomId:'room-2'},{id:'two',roomID:'unit-two',houseRoomId:'room-3'}].map(row=>({...row,kind:'TURNOVER' as const,ownerFunction:'Cleaning' as const,reservationID:'synthetic',guestName:'Synthetic',roomName:row.houseRoomId,units:1,priority:'STANDARD' as const,dueAt:'Today',outcome:'Physical acceptance',evidence:'Synthetic source'}))};f.docs.set('house',{state:{guestCases:[],operatingDate:q.date,rooms:{'room-2':'SPECIAL_HOLD'},roomControls:{}}});f.docs.set('tools',{state:{maintenanceTickets:[{sourceWorkId:'two',defectImpact:'BLOCKING',status:'OPEN',detail:'PRIVATE MAINTENANCE'}]}});expect(await currentPhysicalBlocks(q)).toEqual({status:'CURRENT',unitIds:['unit-one','unit-two']});f.docs.delete('tools');expect(await currentPhysicalBlocks(q)).toEqual({status:'UNAVAILABLE',unitIds:null})});
