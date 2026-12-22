import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {captureTurnoverSheet,readTurnoverSheet,readTurnoverReprint} from '@/server/turnover-sheet';
import {createTurnoverAcceptanceRecord,TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import {verificationBedList} from '@/domain/turnover-training';
import {useTag} from '@/server/map-unit-use';
import type {CloudbedsWorkItem,CloudbedsWorkQueue,CloudbedsWorkState} from '@/domain/cloudbeds-work';

const f=vi.hoisted(()=>({docs:new Map<string,any>(),queue:vi.fn(),blocks:vi.fn(),save:vi.fn()}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsContext:async()=>{
    const queue=await f.queue();
    return {queue,today:{data:{date:queue.date,property:queue.property,asOf:queue.asOf,
        activity:{inHouseUnitIds:[],inHouseUnits:0,lateArrivalUnitIds:[]},
        housekeeping:queue.turnover.map((t:CloudbedsWorkItem)=>({roomID:t.roomID,roomName:t.houseRoomNumber+' - Bed '+t.bedNumber,
            roomBlocked:t.roomBlocked,roomOccupied:t.roomOccupied,occupancyState:t.roomOccupied?'OCCUPIED':'VACANT'})),...queue.fixture}}};
}}));
vi.mock('@/server/binding-store',()=>({listRequirementsBySourceRefs:async()=>[]}));
vi.mock('@/server/turnover-room-map',()=>({readTurnoverRoomMap:async(context:any)=>({current:true,inventory:{current:true,date:context.queue.date,asOf:context.queue.asOf,confirmedAt:context.queue.asOf,rooms:[{roomId:"room-5",units:context.queue.mapUnits??[]}]}})}));
vi.mock('@/server/current-physical-blocks',()=>({currentPhysicalBlocks:f.blocks}));
vi.mock('@/server/house-store',()=>({
    getSharedDocumentRaw:async(key:string)=>f.docs.get(key)??null,
    readSharedDocumentFields:async()=>({state:{operatingDate:'2026-12-04',guestCases:[]}}),
    saveSharedDocument:f.save
}));
const date='2026-12-04',propertyId='8335835769864192';
const at=(hhmm:string)=>new Date(date+'T'+hhmm+':00-06:00');
const bed=(n:number,changes:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({
    id:'unit'+n,kind:'TURNOVER',ownerFunction:'Cleaning',roomID:'bed'+n,roomName:'Bed '+n,houseRoomId:'room-2',houseRoomName:'El Backpacker',houseRoomNumber:2,bedNumber:n,
    units:1,reservationID:'synthetic',guestName:'Synthetic',dueAt:'14:00',outcome:'',evidence:'',priority:'STANDARD',readinessReason:'DEPARTURE',
    mappingConfidence:'EXACT_ID',roomOccupied:false,roomBlocked:false,workReleased:true,releaseState:'RELEASED',...changes
});
const queue=(time:string):CloudbedsWorkQueue=>({
    ok:true,date,asOf:at(time).toISOString(),property:{id:propertyId,name:'Apapacho'},housekeepingAvailable:true,sourceFreshness:'LIVE',
    turnoverTraining:{enabled:true,available:true,propertyId,revision:0},
    counts:{turnoverItems:6,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},
    turnover:[bed(1),bed(2,{roomOccupied:true}),bed(3),bed(4),bed(5,{workReleased:false}),bed(6)],arrivalReadiness:[]
});
const work:Record<string,CloudbedsWorkState>={unit4:{status:'VERIFIED',evidence:[]},unit6:{status:'SUBMITTED',evidence:[]}};
beforeEach(()=>{
    vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at('11:30'));vi.clearAllMocks();f.docs.clear();
    f.docs.set('housekeeping-'+date,{state:work});f.blocks.mockResolvedValue({status:'CURRENT',unitIds:['bed3']});
    f.queue.mockResolvedValue(queue('11:30'));f.save.mockImplementation(async(key,state,revision)=>{
        expect(revision).toBe(0);if(f.docs.has(key))return {ok:false};
        f.docs.set(key,{state});return {ok:true};
    });
});
afterEach(()=>vi.useRealTimers());
it('keeps a continuation off all current sections even if it was on the original sheet',async()=>{
    f.queue.mockResolvedValue({...queue('11:30'),turnover:[bed(1),bed(6)]});
    await captureTurnoverSheet();
    const original=(await readTurnoverSheet(date))!;
    expect(original.unitIds).toContain('bed1');
    const stay={guestName:'Alex Morgan',roomID:'bed1',assignedRooms:[{roomID:'bed1'}],occupiedUnits:1,guestCount:1,guestCountEstimated:false};
    const fixture={counts:{housekeepingAvailable:true},
        arrivals:[{...stay,reservationID:'after',status:'confirmed',checkIn:date,checkOut:'2026-12-06'}],
        departures:[{...stay,reservationID:'before',status:'checked_out',checkIn:'2026-12-02',checkOut:date}],inHouse:[],
        completedMapUses:{bed1:{date,stay:useTag('before'),segment:'segment'}},
        activity:{inHouseUnitIds:[],inHouseUnits:0,lateArrivalUnitIds:[],checkoutUnitIds:['bed1'],pendingArrivalUnitIds:['bed1'],pendingArrivalUnits:1},
        housekeeping:[1,6].map(n=>({roomID:'bed'+n,roomName:'2 - Bed '+n,roomBlocked:false,roomOccupied:false,occupancyState:'VACANT'}))};
    f.queue.mockResolvedValue({...queue('11:30'),turnover:[bed(6)],fixture,mapUnits:[{unitId:'bed1',state:'UNKNOWN'}]});
    const current=await readTurnoverReprint(original);
    expect(current.beds).toEqual([{label:'02 · El Backpacker · Bed 6',added:false}]);
    expect(current.condition).toEqual([]);
    expect(current.review).toEqual([]);
    expect(await readTurnoverSheet(date)).toEqual(original);
    expect(f.save).toHaveBeenCalledTimes(1);
});
it.each(['12:10','13:30'])('uses fresh turnover eligibility on reprint at %s and preserves the original',async(time)=>{
    await captureTurnoverSheet();
    const original=(await readTurnoverSheet(date))!;
    vi.setSystemTime(at(time));
    f.queue.mockResolvedValue({...queue(time),turnover:[bed(6,{houseRoomName:'Renamed room'}),bed(7),bed(8,{workReleased:false}),bed(9,{roomOccupied:true})]});
    const current=await readTurnoverReprint(original);
    expect(current.beds).toEqual([{label:'02 · Renamed room · Bed 6',added:false},{label:'02 · El Backpacker · Bed 7',added:true}]);
    expect(await readTurnoverSheet(date)).toEqual(original);
    expect(f.save).toHaveBeenCalledTimes(1);
});
it('compares existing label-only sheets and refuses stale Cloudbeds data',async()=>{
    const original={date,capturedAt:at('11:00').toISOString(),beds:['02 · El Backpacker · Bed 6']};
    expect((await readTurnoverReprint(original)).beds.map(b=>b.added)).toEqual([true,false]);
    vi.setSystemTime(at('11:40'));
    await expect(readTurnoverReprint(original)).rejects.toThrow('Current verification list unavailable');
    expect(f.save).not.toHaveBeenCalled();
});
it('prints the exact room and bed list that enters verification at handoff with the same evidence',async()=>{
    expect(await captureTurnoverSheet()).toBe('SAVED');
    const sheet=await readTurnoverSheet(date);
    expect(sheet?.beds).toEqual(['02 · El Backpacker · Bed 1','02 · El Backpacker · Bed 6']);
    const verification=verificationBedList(queue('13:30'),work,new Set(['bed3']),at('13:30'));
    expect(verification.map(item=>item.roomName)).toEqual(sheet?.beds.map(label=>label.split(' · ').at(-1)));
    f.queue.mockResolvedValue({...queue('11:35'),turnover:[]});
    vi.setSystemTime(at('11:35'));await captureTurnoverSheet();
    expect(await readTurnoverSheet(date)).toEqual(sheet);expect(f.save).toHaveBeenCalledTimes(1);
});
it('waits for the first Cloudbeds reading from 11:30 onward, then saves only once',async()=>{
    f.queue.mockResolvedValueOnce(queue('11:29'));
    expect(await captureTurnoverSheet()).toBe('NOT_DUE');
    expect(f.save).not.toHaveBeenCalled();
    expect(await captureTurnoverSheet()).toBe('SAVED');
    expect(await readTurnoverSheet(date)).toMatchObject({scheduledMinute:690,capturedAt:at('11:30').toISOString()});
    vi.setSystemTime(at('11:35'));
    expect(await captureTurnoverSheet()).toBe('SAVED');
    expect(f.save).toHaveBeenCalledTimes(1);
});
it('keeps an existing 11 a.m. original intact after the time change',async()=>{
    const old={date,capturedAt:at('11:03').toISOString(),beds:['02 · El Backpacker · Bed 1']};
    f.docs.set('front-desk-turnover-sheet-'+date,{state:old});
    expect(await captureTurnoverSheet()).toBe('SAVED');
    expect(await readTurnoverSheet(date)).toEqual(old);
    expect(f.save).not.toHaveBeenCalled();
});
it('never saves a stale source as an empty sheet and retries when the source recovers',async()=>{
    f.queue.mockResolvedValueOnce({...queue('10:45'),turnover:[]});await expect(captureTurnoverSheet()).rejects.toThrow();
    expect(await readTurnoverSheet(date)).toBeNull();expect(await captureTurnoverSheet()).toBe('SAVED');
});
it.each(['10:59','11:00','11:15','11:29','13:30'])('does not capture at %s',async(time)=>{
    vi.setSystemTime(at(time));expect(await captureTurnoverSheet()).toBe('NOT_DUE');expect(f.queue).not.toHaveBeenCalled();
});

it('drops an inspected automatic move from the current print while preserving the original and separate holds',async()=>{
 const original={date,capturedAt:at('11:00').toISOString(),beds:[],review:[{unitId:'late',label:'05 · El Dorm · Bed 1',reason:'House OS hold'}]};
 f.blocks.mockResolvedValue({status:'CURRENT',unitIds:['late','pending']});
 f.queue.mockResolvedValue({...daily('11:30'),mapUnits:[
  {unitId:'late',state:'INCOMING',occupancy:'VACANT',cloudbedsBlockKnown:true,cloudbedsBlock:false,houseHold:false,moveInspectionAt:at('10:30').toISOString()}
 ]});
 const report=await readTurnoverReprint(original);
 expect(report.review.map(entry=>entry.unitId)).not.toContain('late');
 expect(report.condition.map(entry=>entry.unitId)).not.toContain('late');
 expect(report.review).toContainEqual(expect.objectContaining({unitId:'pending',reason:'On hold'}));
 expect(original.review).toHaveLength(1);
 expect(f.save).not.toHaveBeenCalled();
});
it('places a later checkout in numeric room and bed order for printing and verification',async()=>{
    const upper=bed(11,{houseRoomId:'room-10',houseRoomNumber:10,dueAt:'09:00'}), earlier=bed(10,{dueAt:'10:00'}), added=bed(2,{dueAt:'15:00'});
    f.queue.mockResolvedValue({...queue('11:30'),turnover:[upper,earlier]});
    await captureTurnoverSheet();
    const sheet=(await readTurnoverSheet(date))!;
    expect(sheet.unitIds).toEqual(['bed10','bed11']);
    const current={...queue('13:30'),turnover:[upper,earlier,added]};
    vi.setSystemTime(at('13:30'));f.queue.mockResolvedValue(current);
    expect(verificationBedList(current,work,new Set(),at('13:30')).map(row=>row.roomID)).toEqual(['bed2','bed10','bed11']);
    expect((await readTurnoverReprint(sheet)).beds).toEqual([
        {label:'02 · El Backpacker · Bed 2',added:true},
        {label:'02 · El Backpacker · Bed 10',added:false},
        {label:'10 · El Backpacker · Bed 11',added:false},
    ]);
});

const activity={inHouseUnits:0,inHouseUnitIds:[],lateArrivalUnitIds:['late','blocked'],checkoutUnitIds:['hold','pending']};
const unit=(roomID:string,roomName:string,extra={})=>({roomID,roomName,roomOccupied:false,roomBlocked:false,occupancyState:'VACANT',...extra});
const housekeeping=[unit('empty','22 PR Party Forever'),unit('late','05 - bed 1'),unit('released','10 - bed 3'),
    unit('blocked','05 - bed 2',{roomBlocked:true}),unit('hold','04 - bed 2',{roomOccupied:true,occupancyState:'OCCUPIED'}),
    unit('pending','23 - bed 3'),unit('bed1','02 - bed 1'),unit('bed3','02 - bed 3')];
const turnoverDay={due:['hold','pending'],overnight:['empty','bed1','bed3','late'],unblocked:['released','blocked'],blocked:[]};
const daily=(time:string,changes={})=>({...queue(time),turnover:[bed(1)],fixture:{activity,housekeeping,turnoverDay,...changes}});
it('separates released beds, pending arrivals, empty private rooms and lifted blocks from desk-only exceptions',async()=>{
    f.queue.mockResolvedValue(daily('11:30'));
    await captureTurnoverSheet();
    const sheet=(await readTurnoverSheet(date))!;
    expect(sheet.unitIds).toEqual(['bed1']);
    expect(sheet.condition?.map(row=>[row.unitId,row.reason])).toEqual([
        ['late','Arrival still pending'],['released','Block ended'],['empty','Vacant overnight']]);
    expect(sheet.review?.map(row=>row.unitId)).toEqual(['hold','pending']);
    expect(sheet.partial).toBe(false);
    vi.setSystemTime(at('14:15'));
    f.queue.mockResolvedValue({...daily('14:15',{housekeeping:housekeeping.map(u=>u.roomID==='bed1'?{...u,roomOccupied:true}:u)}),turnover:[]});
    const report=await readTurnoverReprint(sheet);
    expect(report.beds).toEqual([]);
    expect(report.review.map(row=>row.unitId)).toEqual(['bed1','hold','pending']);
    expect(report.condition.every(row=>!row.added)).toBe(true);
    expect(await readTurnoverSheet(date)).toEqual(sheet);
    expect(f.save).toHaveBeenCalledTimes(1);
});
it('keeps conflicting vacancy and in-house signals for desk review',async()=>{
    const original={date,capturedAt:at('11:00').toISOString(),beds:[],unitIds:[]};
    vi.setSystemTime(at('14:15'));
    f.queue.mockResolvedValue({...daily('14:15',{turnoverDay:{...turnoverDay,due:['released']},
        activity:{...activity,inHouseUnitIds:['released'],inHouseUnits:1}}),turnover:[]});
    const result=await readTurnoverReprint(original);
    expect(result.review.find(row=>row.unitId==='released')?.reason).toMatch(/Occupied/);
    expect(result.condition.some(row=>row.unitId==='released')).toBe(false);
});
it('ignores Apapacho DND while excluding blocked, refused, duplicate and unavailable inventory',async()=>{
    const original={date,capturedAt:at('11:00').toISOString(),beds:[]};
    const changed=housekeeping.map(u=>u.roomID==='late'?{...u,doNotDisturb:true}:u.roomID==='empty'?{...u,refusedService:true}:u);
    f.queue.mockResolvedValue({...daily('11:30',{housekeeping:[...changed,unit('dup','10 - bed 3')]}),
        turnover:[bed(3,{roomBlocked:true})]});
    const report=await readTurnoverReprint(original);
    expect(report.beds).toEqual([]);
    expect(report.condition.map(c=>c.unitId)).toEqual(['bed1','late']);
    f.queue.mockResolvedValue(daily('11:30',{activity:{...activity,inHouseUnitIds:null}}));
    expect(await readTurnoverReprint(original)).toMatchObject({beds:[],condition:[],partial:true});
});
it('checks current vacancies on a midday start without inventing overnight evidence',async()=>{
    const original={date,capturedAt:at('11:00').toISOString(),beds:[]};
    const fixture={turnoverDay:undefined,lastOccupiedAt:{empty:'2026-12-03T15:00:00Z'},completedMapUses:{},
        mapUseHistory:{from:'2026-12-01',through:'2026-12-03',units:{empty:{date:'2026-12-03'}}}};
    f.queue.mockResolvedValue(daily('11:30',fixture));
    expect((await readTurnoverReprint(original)).condition.map(r=>r.unitId)).toContain('empty');
    f.queue.mockResolvedValue(daily('11:30',{...fixture,mapUseHistory:undefined}));
    expect((await readTurnoverReprint(original)).condition).toContainEqual(expect.objectContaining({unitId:'empty',reason:'Daily vacancy check'}));
});
it('moves a pending departure to cleaning when released and flags it once on reprint',async()=>{
    f.queue.mockResolvedValue(daily('11:30'));await captureTurnoverSheet();
    const original=(await readTurnoverSheet(date))!;
    vi.setSystemTime(at('11:40'));
    f.queue.mockResolvedValue({...daily('11:40'),turnover:[bed(1),bed(2,{roomID:'pending',houseRoomId:'room-23',houseRoomNumber:23,bedNumber:3})]});
    const report=await readTurnoverReprint(original);
    expect(report.beds.map(r=>r.added)).toEqual([false,true]);
    expect(report.review.map(r=>r.unitId)).toEqual(['hold']);
});

it('puts unfinished prior releases under Check Condition once and leaves the original alone',async()=>{
    const original={date,capturedAt:at('11:00').toISOString(),beds:[],unitIds:[]};
    const item=bed(1,{readinessReason:'PRIOR_RELEASE'});
    f.queue.mockResolvedValue({...queue('11:30'),turnover:[item]});
    const result=await readTurnoverReprint(original);
    expect(result.beds).toEqual([]);
    expect(result.review).toEqual([]);
    expect(result.condition).toEqual([expect.objectContaining({unitId:'bed1',reason:'Previous release · inspection required',added:true})]);
    f.docs.set('housekeeping-'+date,{state:{unit1:{status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Desk',at('11:00').toISOString())}}});
    expect((await readTurnoverReprint(original)).condition).toEqual([]);
    expect(f.save).not.toHaveBeenCalled();
});

it.each(['OCCUPIED','INCOMPLETE'])('drops confirmed occupants from all current sheet sections including prior reviews (%s)',async occupancyState=>{
    const ids=['hold','released','empty'];
    const original={date,capturedAt:at('11:00').toISOString(),beds:['10 · El Backpacker · Bed 3'],unitIds:['released'],
        review:[{unitId:'hold',label:'04 · El Wonderwall · Bed 2',reason:'Occupied'}]};
    const current=housekeeping.map(u=>ids.includes(u.roomID)?{...u,roomOccupied:true,occupancyState,occupancyBasis:'CONTRADICTORY'}:u);
    f.queue.mockResolvedValue(daily('11:30',{housekeeping:current,activity:{...activity,inHouseUnits:3,inHouseUnitIds:ids},
        completedMapUses:{released:{date},empty:{date}}}));
    const report=await readTurnoverReprint(original);
    expect(report.review.map(r=>r.unitId)).toEqual(['pending']);
    expect(report.condition.map(c=>c.unitId)).toEqual(['late']);
    expect(report.beds.map(b=>b.label)).toEqual(['02 · El Backpacker · Bed 1']);
    expect(original.review).toHaveLength(1);
    expect(f.save).not.toHaveBeenCalled();
});

it('keeps an Apapacho checkout with DND on the cleaning list without altering the original',async()=>{
 const original={date,capturedAt:at('11:00').toISOString(),beds:[]};
 const units=housekeeping.map(u=>u.roomID==='bed1'?{...u,doNotDisturb:true}:u);
 f.queue.mockResolvedValue({...daily('11:30',{housekeeping:units}),mapUnits:[
  {unitId:'empty',state:'VACANT',occupancy:'VACANT'},
  {unitId:'late',state:'ASSIGNED',occupancy:'VACANT',pendingArrivalCount:1}
 ]});
 const report=await readTurnoverReprint(original);
 expect(report.beds).toEqual([{label:'02 · El Backpacker · Bed 1',added:true}]);
 expect(report.condition.map(c=>c.unitId)).toEqual(['released','empty']);
 expect(report.review.map(row=>row.unitId)).not.toContain('bed1');
 expect(original.beds).toEqual([]);
 expect(report.review).toContainEqual(expect.objectContaining({unitId:'late',reason:'Arrival assigned · check inspection'}));
 expect(f.save).not.toHaveBeenCalled();
});

it('prints released blocks and reversed occupancy once under Check Condition and keeps the original',async()=>{
 const original={date,capturedAt:at('11:30').toISOString(),beds:[],review:[{unitId:'bed1',label:'02 · El Backpacker · Bed 1',reason:'House OS hold'}]};
 const first=bed(1,{readinessReason:'PRIOR_RELEASE',conditionCheck:'BLOCK_ENDED',conditionCheckAfter:at('11:25').toISOString()});
 const second=bed(2,{readinessReason:'PRIOR_RELEASE',conditionCheck:'OCCUPANCY_ENDED',conditionCheckAfter:at('11:28').toISOString()});
 f.queue.mockResolvedValue({...queue('11:30'),turnover:[first,second],mapUnits:[{unitId:'bed1',state:'INSPECTION'},{unitId:'bed2',state:'INSPECTION'}]});
 const current=await readTurnoverReprint(original);
 expect(current.condition.map(item=>item.unitId)).toEqual(['bed1','bed2']);
 expect(current.review).toEqual([]);
 expect(current.beds).toEqual([]);
 expect(original.review).toHaveLength(1);
 expect(f.save).not.toHaveBeenCalled();
});

it('rechecks every confirmed vacancy daily even when a prior pass makes it ready for an arrival',async()=>{
    const fixture={housekeeping:[unit('prior','02 - bed 1'),unit('today','02 - bed 2'),unit('private','27 PR el mezcal'),
        unit('held','02 - bed 4',{roomBlocked:true}),unit('unsafe','02 - bed 5',{sourceRoomOccupied:true})],
        turnoverDay:{due:[],overnight:['prior','private'],unblocked:[],blocked:[]}};
    const mapUnits=[{unitId:'today',state:'VACANT',inspectedToday:true},
        {unitId:'prior',state:'INCOMING',inspectedToday:false,pendingArrivalCount:1},
        {unitId:'private',state:'VACANT',inspectedToday:false}];
    f.queue.mockResolvedValue({...queue('11:30'),fixture,turnover:[],mapUnits});
    await captureTurnoverSheet();
    const original=(await readTurnoverSheet(date))!;
    expect(original.condition?.map(row=>row.unitId)).toEqual(['prior','private']);
    const report=await readTurnoverReprint(original);
    expect(report.condition.map(row=>[row.unitId,row.added])).toEqual([['prior',false],['private',false]]);
    expect(report.excluded.map(row=>row.unitId)).toEqual(['today','held','unsafe']);
    expect(report.beds).toEqual([]);
    f.queue.mockResolvedValue({...queue('11:30'),fixture:{...fixture,housekeeping:fixture.housekeeping.slice(1)},turnover:[],mapUnits});
    expect((await readTurnoverReprint(original)).review).toContainEqual(expect.objectContaining({unitId:'prior'}));
    expect(await readTurnoverSheet(date)).toEqual(original);
    expect(f.save).toHaveBeenCalledTimes(1);
});

it('separates nominal departures from actual checkouts including checkouts before the day rolls over',async()=>{
    const fixture={activity:{...activity,checkoutUnitIds:['bed2']},
        turnoverDay:{due:[],overnight:['bed1','bed2','bed3'],unblocked:[],blocked:[]},
        lastOccupiedAt:{bed1:'2026-12-03T17:00:00Z',bed2:'2026-12-03T22:00:00Z',bed3:'2026-12-03T22:00:00Z'},
        completedMapUses:{bed1:{date:'2026-12-02'},bed3:{date}}};
    f.blocks.mockResolvedValue({status:'CURRENT',unitIds:[]});
    f.queue.mockResolvedValue({...queue('11:30'),turnover:[bed(1),bed(2),bed(3)],fixture});
    const original={date,capturedAt:at('11:30').toISOString(),unitIds:['bed1'],beds:['02 · El Backpacker · Bed 1']};
    const report=await readTurnoverReprint(original);
    expect(report.condition).toEqual([expect.objectContaining({unitId:'bed1',reason:'Vacant overnight',added:true})]);
    expect(report.beds.map(row=>row.label)).toEqual(['02 · El Backpacker · Bed 2','02 · El Backpacker · Bed 3']);
    expect(report.review).toEqual([]);
    expect(f.save).not.toHaveBeenCalled();
});

it('keeps overnight and midday checks in sync with the inspection queue, leaving the original intact',async()=>{
 const input={...queue('11:30'),turnover:[1,2,3].map(n=>bed(n,{id:'unit'+n+'_prior',readinessReason:'PRIOR_RELEASE',
    conditionCheck:'DAILY_VACANCY',conditionCheckAfter:at('07:05').toISOString()})),
    fixture:{turnoverDay:{due:[],overnight:['bed1'],unblocked:[],blocked:[]}}};
 f.queue.mockResolvedValue(input);
 const original={date,capturedAt:at('11:30').toISOString(),beds:[]};
 const current=await readTurnoverReprint(original);
 const eligible=verificationBedList(input,{},new Set(['bed3']),at('11:30'),true);
 expect(current.condition.map(item=>item.unitId)).toEqual(eligible.map(item=>item.roomID));
 expect(current.condition.map(item=>item.reason)).toEqual(['Vacant overnight','Daily vacancy check']);
 expect(current.beds).toEqual([]);
 expect(f.save).not.toHaveBeenCalled();
});
