import assert from 'node:assert/strict';
import {basename,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {writeFileSync} from 'node:fs';
import {operatingDateFor} from '@/domain/operating-day';
import {seedRuntime} from '@/simulator/seed';
import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {buildPreviewGuestSource} from '@/server/preview-guest-fixtures';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {cloudbedsCandidates,guestCandidates} from '@/server/requirement-engine';
import {getSharedDocumentRaw,saveSharedDocument} from '@/server/house-store';
import {upsertRequirement} from '@/server/binding-store';
import type {GuestCase} from '@/domain/types';
import type {Requirement} from '@/domain/requirement';

const db=process.env.HOUSEOS_DB_PATH;
assert(db && resolve(dirname(dirname(db)))===resolve(tmpdir()) && basename(dirname(db)).startsWith('houseos-e2e-'));
assert(process.env.HOUSEOS_E2E==='1'&&!Object.keys(process.env).some(k=>/VERCEL|SUPABASE|CLOUDBEDS/.test(k)));
const property='8335835769864192',date=operatingDateFor(),stamp=new Date().toISOString();
const previous=new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10);
const mode=process.argv.at(-1);
assert(mode==='obstruction'||mode==='room-move');
const unit=mode==='room-move'?'123-3':'124-3',party='TESTMOVE',target='123-6';
const {today}=buildPreviewGuestSource({enabled:true,runTag:'PR65-INSPECTION',operatingDate:date,cleaningTurnover:true,birthdaySource:'READY',
  startedAt:stamp,expiresAt:new Date(Date.now()+3600000).toISOString()});
for(const item of [...today.rooms,...today.housekeeping,...today.departures,...today.departures[0].assignedRooms]){
  item.roomName='25 - bed 3';item.roomID=unit;
}
Object.assign(today.housekeeping[0],{occupancyState:'VACANT'});
const moved={roomID:target,roomName:'25 - bed 6'};
today.inHouse=[{...today.departures[0],...moved,status:'checked_in',guestName:'Synthetic moved guest',reservationID:party,assignedRooms:[moved]}];
Object.assign(today.counts,{inHouseGuests:1,inHouseReservations:1});
const tools=withApapachoLivePolicy({people:[],maintenanceTickets:[],calendarEvents:[],scheduleAssignments:[],scheduleStatus:'DRAFT'});
const item=buildCloudbedsOperationsQueue(today).turnover.find(row=>row.roomID===unit);
assert(item?.workReleased && item.houseRoomId);
const incident:GuestCase={id:'FD-AUTO-MOVE-'+party+'-'+unit+'-'+previous,reservationID:party,category:'Room move turnover',
  immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic moved guest',time:previous+'T12:00:00Z',severity:'medium',
  detail:'Synthetic physical room move',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:item.houseRoomId,
  blockedUnitIds:[unit],guestOutcome:'UNKNOWN'};
async function save(scope:string,state:unknown){
  const before=await getSharedDocumentRaw(scope);
  const result=await saveSharedDocument(scope,state,before?.revision||0,'Synthetic rehearsal');
  assert(result.ok);
  return result.document.revision;
}
const previousHouse=(await getSharedDocumentRaw('house'))?.state as typeof seedRuntime|undefined;
const houseRevision=await save('house',{...seedRuntime,...previousHouse,operatingDate:date,
  guestCases:[...(previousHouse?.guestCases||[]),...(mode==='room-move'?[incident]:[])]});
await save('tools',tools);
await save('canonical:'+property+':pms-today',{schemaVersion:1,domain:'pms-today',source:'SYNTHETIC_CI',propertyId:property,
  syncedAt:stamp,serviceDate:date,data:today,attempts:1});
await save('cloudbeds-room-move-ledger-v1',{version:1,assignments:{},moves:mode==='room-move'?[{
  id:'synthetic-move',operatingDate:previous,reservationID:party,detectedAt:incident.time,fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',
  removedUnits:[{roomID:unit}],addedUnits:[moved]}]:[]});
await save('turnover-training-apapacho-v1',{version:1,propertyId:property,enabled:false});
const work={status:'OPEN' as const,evidence:[],updatedBy:'Synthetic cleaner',updatedAt:stamp};
const previousWork=(await getSharedDocumentRaw('housekeeping-'+date))?.state as Record<string,unknown>|undefined;
const workRevision=await save('housekeeping-'+date,{...previousWork,[item.id]:work});
const requirements:Requirement[]=cloudbedsCandidates(item,work,tools,false);
assert(requirements.length);
if(mode==='room-move'){
  const linked=guestCandidates(incident,tools);
  assert(linked.length);
  requirements.push(...linked);
}
for(const demand of requirements)await upsertRequirement(demand);
writeFileSync(db+'.physical.json',JSON.stringify({date,workId:item.id,caseId:incident.id,houseRevision,workRevision}));
