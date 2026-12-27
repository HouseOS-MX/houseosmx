// Installed only in a generated rehearsal branch. No route is mounted in House OS.
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { buildPreviewGuestSource } from '@/server/preview-guest-fixtures';
import { buildCloudbedsOperationsQueue } from '@/server/cloudbeds-operations';
import { cloudbedsCandidates } from '@/server/requirement-engine';
import { barDeliveryDate } from '@/domain/bar-replenishment';
import { bathroomRequirement } from '@/domain/w35-condition';
import { upsertRequirement } from '@/server/binding-store';
import { withApapachoLivePolicy } from '@/config/properties/apapacho-live-policy';
import { completedBedInspections } from '@/domain/inspection-day-summary';
import type { CloudbedsWorkState } from '@/domain/cloudbeds-work';
import { operatingDateFor } from '@/domain/operating-day';
import { seedRuntime } from '@/simulator/seed';
import { getSharedDocumentRaw, saveSharedDocument } from '@/server/house-store';
// @ts-ignore Generated beside this file in the temporary preview only.
import config from './run.json';

const property = '8335835769864192';
const db = 'https://wluxojasxylcvqkgiwae.supabase.co';
export async function POST(request: Request) {
  const env = process.env;
  const token = request.headers.get('authorization') || '';
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'preview/front-desk-inspection-continuity' ||
      env.HOUSEOS_PREVIEW_ISOLATED !== 'true' || env.SUPABASE_URL !== db || env.NEXT_PUBLIC_SUPABASE_URL !== db ||
      env.HOUSEOS_REQUIRE_MANAGED_DB !== 'true' || Date.now() >= config.expires ||
      createHash('sha256').update(token).digest('hex') !== config.digest) return new Response(null, {status: 403});
  const body = await request.json();
  const roleActors=config.staffSaves?[['81','Bar Manager'],['82','Cleaning'],['83','Maintenance']] as const:[];
  const accounts=[['01','Owner'],['02','Reception'],...roleActors] as const;
  const key = env.SUPABASE_SECRET_KEY?.trim();
  if (!key) throw Error('Missing isolated credential');
  const headers: Record<string,string> = {apikey:key,'Content-Type':'application/json',Prefer:'return=minimal'};
  if (!key.startsWith('sb_secret_')) headers.Authorization='Bearer '+key;
  async function account(code:string,role:string,active:boolean,pin?:string) {
    // Refuse to create or alter any other identity, even in this dedicated database.
    const salt=randomBytes(16).toString('hex');
    const changes=active?{active,pin_salt:salt,pin_hash:scryptSync(pin!,salt,32).toString('hex')}:{active};
    const filter=new URLSearchParams({user_code:'eq.'+code,role:'eq.'+role,display_name:'eq.Rehearsal '+role});
    if(code!=='01'&&code!=='02'){
      if(!roleActors.some(([allowed,name])=>code===allowed&&name===role))throw Error('Unknown preview role');
      const id='00000000-0000-4000-8000-0000000000'+code;
      filter.set('id','eq.'+id);
      if(active){
        const created=await fetch(db+'/rest/v1/houseos_users?on_conflict=id',{method:'POST',headers:{...headers,Prefer:'resolution=ignore-duplicates,return=minimal'},redirect:'error',body:JSON.stringify({id,user_code:code,display_name:'Rehearsal '+role,role,...changes})});
        if(!created.ok)throw Error('Synthetic staff account setup failed');
      }
    }
    const result=await fetch(db+'/rest/v1/houseos_users?'+filter,{method:'PATCH',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify(changes),redirect:'error'});
    if (!result.ok || (await result.json()).length!==1) throw Error('Synthetic account setup failed');
  }
  if(body.action==='close') {
    for(const [code,role] of accounts) await account(code,role,false);
    return Response.json({closed:true});
  }
  const date=operatingDateFor(),stamp=new Date().toISOString();
  if(date!==config.date) return Response.json({error:'Operating day changed. Start another rehearsal.'},{status:409});
  const {today}=buildPreviewGuestSource({enabled:true,runTag:'PR65-INSPECTION',operatingDate:date,cleaningTurnover:true,birthdaySource:'READY',startedAt:stamp,expiresAt:new Date(config.expires).toISOString()});
  today.inHouse=[];Object.assign(today.counts,{inHouseReservations:0,inHouseGuests:0,availableUnits:1,configuredBedCapacity:1});
  const unitId='synthetic-rehearsal-'+config.run;
  for(const unit of [...today.rooms,...today.housekeeping,...today.departures,...(today.departures[0].assignedRooms||[])]){
    unit.roomName='2 - bed 1';unit.roomID=unitId;
  }
  const target=buildCloudbedsOperationsQueue(today).turnover[0];
  if(!target?.workReleased||target.bedNumber!==1||target.houseRoomNumber!==2)throw Error('Incorrect synthetic bed');
  if(config.staffSaves) {
    const unit={roomID:'synthetic-occupied-'+config.run,roomName:'4 - bed 1'};
    today.inHouse=[{...today.departures[0],...unit,assignedRooms:[unit],reservationID:'TEST-GUEST-'+config.run,
      guestName:'Synthetic rehearsal guest',status:'checked_in',checkOut:new Date(Date.now()+3*86400000).toISOString().slice(0,10)}];
    today.rooms.push({...today.rooms[0],...unit});
    today.housekeeping.push({...today.housekeeping[0],...unit,roomOccupied:true,roomCondition:'clean'});
    Object.assign(today.counts,{inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,configuredBedCapacity:2,liveRoomUnits:2});
  }
  async function save(scope:string,state:unknown){
    const previous=await getSharedDocumentRaw(scope);
    const result=await saveSharedDocument(scope,state,previous?.revision||0,'Synthetic rehearsal');
    if(!result.ok)throw Error('Concurrent fixture update');
  }
  if(body.action==='prepare' && config.phase==='A') {
    if(!/^\d{4}$/.test(body.ownerPin)||!/^\d{4}$/.test(body.deskPin))return new Response(null,{status:400});
    // This synthetic checkout has already been submitted by Cleaning. Exercise the
    // regular inspection workflow at any hour, including the training turnover window.
    // Dedicated synthetic preview only. Exercise a first-bed inspection even
    // when an earlier rehearsal ran in the same operating day.
    await save('dorm-inspections-'+property+'-'+date,[]);
    await save('turnover-training-apapacho-v1',{version:1,propertyId:property,enabled:false});
    const tools=withApapachoLivePolicy({people:[],maintenanceTickets:[],calendarEvents:[],scheduleAssignments:[],scheduleStatus:'DRAFT'});
    if(config.staffSaves){
      const bucket='houseos-staff-photos';
      let metadata=await fetch(db+'/storage/v1/bucket/'+bucket,{headers,redirect:'error'});
      if(!metadata.ok){
        const created=await fetch(db+'/storage/v1/bucket',{method:'POST',headers,redirect:'error',body:JSON.stringify({id:bucket,name:bucket,public:false,file_size_limit:2097152,allowed_mime_types:['image/webp']})});
        if(!created.ok)throw Error('Private preview photo storage could not be prepared: '+created.status);
        metadata=await fetch(db+'/storage/v1/bucket/'+bucket,{headers,redirect:'error'});
      }
      const photoStorage=await metadata.json();
      if(!metadata.ok||photoStorage.id!==bucket||photoStorage.public!==false||Number(photoStorage.file_size_limit)!==2097152||JSON.stringify(photoStorage.allowed_mime_types)!=='["image/webp"]')throw Error('Private preview photo storage differs from the intended configuration');
      const response=await fetch(db+'/rest/v1/houseos_standards?on_conflict=id',{method:'POST',
        headers:{...headers,Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({
          id:'4a8ba9dc-e4ef-4e16-92dd-766fff765398',standard_key:'synthetic-staff-save-rehearsal',
          property_id:property,domain:'Guest experience',title:'Synthetic staff-save rehearsal',statement:'A synthetic operational standard for staff-save checks.',status:'ACTIVE'
        })});
      if(!response.ok)throw Error('Synthetic staff-save Standard setup failed: '+response.status);
    }
    if(config.staffSaves) Object.assign(tools,{people:[{id:'REHEARSAL-PERSON-'+config.run,name:'Synthetic rehearsal colleague',primaryFunction:'Front Desk',functions:['Front Desk'],active:true,capabilities:[]}],calendarEvents:[{
      id:'REHEARSAL-EVENT-'+config.run,title:'Synthetic release rehearsal',type:'EVENT',date,
      start:'18:00',end:'19:00',location:'Synthetic',owner:'Management',status:'DRAFT',guestFacing:false,
    }]});
    if(config.staffSaves){
      // Only a future synthetic shift is eligible for the release rehearsal.
      const shiftDate=new Date(date+'T12:00:00Z');
      shiftDate.setUTCDate(shiftDate.getUTCDate()+8-(shiftDate.getUTCDay()||7));
      const shiftDay=shiftDate.toISOString().slice(0,10);
      Object.assign(tools,{scheduleAssignments:[{id:'REHEARSAL-SHIFT-'+config.run,date:shiftDay,
        function:'Front Desk',position:'FD Staff AM',personId:'REHEARSAL-PERSON-'+config.run,
        person:'Synthetic rehearsal colleague',start:'07:00',end:'14:00',location:'Apapacho',status:'DRAFT'}]});
      // Build the ordinary capacity queue from a single artificial conflict without any provider call.
      const {prepareSyntheticCapacity}=await import('./capacity');
      const id='synthetic-capacity-'+config.run;
      const signal={id,state:'CONFIRMED_OVERBOOKING',scope:'PROPERTY',date,capacity:1,demandUnits:2,maxDemandUnits:2,excessUnits:1,propertyCapacity:1,propertyDemandUnits:2,propertyMaxDemandUnits:2,unknownPhysicalCategoryUnits:0,unknownReservationCategoryUnits:0,pressureRoomTypes:[],reason:'Synthetic pressure',reservations:[{reservationID:id,guestName:'Synthetic capacity guest',checkIn:date,checkOut:date,totalUnits:2,maxUnits:2,scopeUnits:2,unknownCategoryUnits:0,unitCountExact:true}]} as const;
      const capacity={ok:true,source:'cloudbeds',freshness:'LIVE',status:'LIVE',property:{id:property,name:'Synthetic'},date,horizonEnd:date,asOf:stamp,coverage:{physicalCapacity:1,physicalUnitsWithExactCategory:1,unknownPhysicalCategoryUnits:0,reservations:1,exactUnitCountReservations:1,unknownUnitCountReservations:0,unknownReservationCategoryUnits:0,daysScanned:1},counts:{confirmedOverbookings:1,capacityRisks:0,confirmedDates:1,riskDates:0},signals:[{...signal,reservations:[...signal.reservations],pressureRoomTypes:[]}],sourceRule:'Synthetic save rehearsal',mutationBoundary:'Preview only'} satisfies import('@/server/cloudbeds-capacity').CloudbedsCapacitySnapshot;
      await save('cloudbeds-capacity-snapshot-v1',{version:1,snapshot:capacity});
      await save('tools',tools);
      await prepareSyntheticCapacity(capacity,{});
      await upsertRequirement(bathroomRequirement({id:crypto.randomUUID(),propertyId:property,observationId:'handover-'+config.run,location:'Synthetic handover '+config.run,problemClass:'CLEANLINESS',detail:'Synthetic carry-forward work',createdAt:stamp}));
      const repair={id:'REHEARSAL-REPAIR-'+config.run,title:'Synthetic repair '+config.run,area:'Synthetic',owner:'Maintenance',detail:'Synthetic maintenance work',severity:'NORMAL',status:'OPEN',reportedAt:stamp,due:date,evidence:[]};
      Object.assign(tools,{maintenanceTickets:[repair]});
      const template={title:'Synthetic shift '+config.run,area:'Reception',version:1,status:'DRAFT' as const,owner:'Synthetic manager',changeNote:''};
      Object.assign(tools,{
        checklists:[...(tools.checklists||[]),{...template,id:'CHECKLIST-'+config.run,items:[]}],
        standards:[...(tools.standards||[]),{...template,id:'STANDARD-'+config.run,intent:'Synthetic shift standard',criteria:[],evidence:'Inspection',verifier:'Synthetic manager',frequency:'Weekly',failureResponse:'Review'}]
      });
      const delivery=barDeliveryDate(date),supply='synthetic-supply-'+config.run;
      await save('bar-order:'+property+':'+delivery,{id:delivery,deliveryDate:delivery,status:'ORDERED',sourceAsOf:stamp,sourceFreshness:'STALE',standardRevision:1,lines:[{uuid:supply,name:'Synthetic rehearsal supply',current:4,par:12,quantity:8,unit:'bottle',unitCost:20,estimatedAmount:160,purchaseQuantity:8,purchaseAmount:160,purchaseUnit:'bottle',outstanding:0,warnings:[],reason:null,purchaseWarning:null}],sales:{startDate:date,endDate:date,units:0,confirmedDays:1,requiredDays:1,asOf:stamp,warning:'Synthetic quantities'},createdAt:stamp,history:[]});
      await save('bar-order-index:'+property,{schemaVersion:1,open:[{id:delivery,deliveryDate:delivery,lines:[{uuid:supply,quantity:8,received:0,unit:'bottle'}]}],receipts:[]});
      const eventId='REHEARSAL-SHEET-'+config.run;
      (tools.calendarEvents??=[]).push({id:eventId,title:'Synthetic shift checklist',type:'EVENT',date,start:'12:00',end:'20:00',location:'Synthetic',owner:'Management',status:'PUBLISHED',guestFacing:false});
      Object.assign(tools,{eventPlans:[{
        id:'PLAN-'+eventId,eventId,status:'PUBLISHED',intention:'Test shift work',guestPromise:'Synthetic welcome',
        propertyExpression:'Personal welcome',antiStandards:[],decisionRules:[],dependencies:[],contingencies:[],
        contentCapture:[],closeConditions:[],notes:'',successMeasures:[],
        departmentWork:[{id:'desk-welcome',department:'Operations',task:'Synthetic welcome check',phase:'DURING',status:'OPEN',owner:'Management',scheduledAt:date+'T12:00'}]
      }]});
    }
    if(config.staffSaves){
      for(const suffix of ['DEBRIEF','RESULTS']){
        const id='REHEARSAL-'+suffix+'-'+config.run;
        (tools.calendarEvents??=[]).push({id,title:'Synthetic '+suffix,type:'EVENT',date,start:'15:00',end:'16:00',location:'Synthetic',owner:'Management',status:'PUBLISHED',guestFacing:false});
        (tools.eventPlans??=[]).push({id:'PLAN-'+id,eventId:id,status:'PUBLISHED',intention:'Synthetic release test',guestPromise:'Welcome synthetic guests',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'Synthetic planning note',performance:{},successMeasures:[]});
      }
    }
    const payments=config.staffSaves?['schedule','paid','evidence'].map(label=>({
      id:'REHEARSAL-PAY-'+label+'-'+config.run,vendor:'Synthetic '+label,purpose:'Preview only',
      amount:20,due:date,status:'APPROVED',owner:'Synthetic creator',propertyId:property,
      requester:{id:'REHEARSAL-REQUESTER',name:'Synthetic creator'},history:[],evidence:[]
    })):[];
    await save('house',{...seedRuntime,operatingDate:date,payments:[...seedRuntime.payments,...payments]});await save('tools',tools);
    const workScope='housekeeping-'+date,previous=await getSharedDocumentRaw(workScope);
    const state=(previous?.state||{}) as Record<string,unknown>;
    if(Object.hasOwn(state,target.id))throw Error('Rehearsal ID already used');
    const work={status:'SUBMITTED' as const,evidence:[],updatedBy:'Synthetic Cleaning',updatedAt:stamp};
    const saved=await saveSharedDocument(workScope,{...state,[target.id]:work},previous?.revision||0,'Synthetic rehearsal');
    if(!saved.ok)throw Error('Concurrent inspection setup');
    const candidates=cloudbedsCandidates(target,work,tools,false);
    if(!candidates.length)throw Error('Missing inspection requirement');
    for(const candidate of candidates)await upsertRequirement(candidate);
    for(const [code,role] of roleActors){const pin=body.rolePins?.[code];if(typeof pin!=='string'||!/^\d{4}$/.test(pin))throw Error('Invalid synthetic role credentials');await account(code,role,true,pin);}
    await account('01','Owner',true,body.ownerPin);await account('02','Reception',true,body.deskPin);
  } else if (body.action!=='refresh') return new Response(null,{status:400});
  await save('canonical:'+property+':pms-today',{schemaVersion:1,domain:'pms-today',source:'CLOUDBEDS_PMS',propertyId:property,syncedAt:stamp,serviceDate:date,data:today,attempts:1});
  // A legacy build cannot count new-standard receipts retained from earlier
  // rehearsals. Compare each UI to its actual ledger at the same revision.
  const ledger=await getSharedDocumentRaw('housekeeping-'+date);
  const items=ledger?.state as Record<string,CloudbedsWorkState>;
  if(!ledger||items?.[target.id]?.status!=='SUBMITTED'||items[target.id].acceptance)
    throw Error('Synthetic inspection must still be awaiting verification');
  const completed=completedBedInspections(items,date,Date.now());
  return Response.json({date,id:target.id,run:config.run,phase:config.phase,source:config.source,completed,revision:ledger.revision});
}
