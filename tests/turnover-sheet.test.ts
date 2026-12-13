import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {captureTurnoverSheet,readTurnoverSheet,readTurnoverReprint} from '@/server/turnover-sheet';
import {verificationBedList} from '@/domain/turnover-training';
import type {CloudbedsWorkItem,CloudbedsWorkQueue,CloudbedsWorkState} from '@/domain/cloudbeds-work';

const f=vi.hoisted(()=>({docs:new Map<string,any>(),queue:vi.fn(),blocks:vi.fn(),save:vi.fn()}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:f.queue}));
vi.mock('@/server/current-physical-blocks',()=>({currentPhysicalBlocks:f.blocks}));
vi.mock('@/server/house-store',()=>({
    getSharedDocumentRaw:async(key:string)=>f.docs.get(key)??null,
    readSharedDocumentFields:async()=>({state:{operatingDate:'2026-12-04',guestCases:[]}}),
    saveSharedDocument:f.save
}));
const date='2026-12-04',propertyId='8335835769864192';
const at=(hhmm:string)=>new Date(date+'T'+hhmm+':00-06:00');
const bed=(n:number,changes:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({
    id:'unit'+n,kind:'TURNOVER',ownerFunction:'Cleaning',roomID:'bed'+n,roomName:'Bed '+n,houseRoomId:'room2',houseRoomName:'El Backpacker',houseRoomNumber:2,bedNumber:n,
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
    vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at('11:00'));vi.clearAllMocks();f.docs.clear();
    f.docs.set('housekeeping-'+date,{state:work});f.blocks.mockResolvedValue({status:'CURRENT',unitIds:['bed3']});
    f.queue.mockResolvedValue(queue('11:00'));f.save.mockImplementation(async(key,state,revision)=>{
        expect(revision).toBe(0);if(f.docs.has(key))return {ok:false};
        f.docs.set(key,{state});return {ok:true};
    });
});
afterEach(()=>vi.useRealTimers());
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
    vi.setSystemTime(at('11:10'));
    await expect(readTurnoverReprint(original)).rejects.toThrow('Current verification list unavailable');
    expect(f.save).not.toHaveBeenCalled();
});
it('prints the exact room and bed list that enters verification at handoff with the same evidence',async()=>{
    expect(await captureTurnoverSheet()).toBe('SAVED');
    const sheet=await readTurnoverSheet(date);
    expect(sheet?.beds).toEqual(['02 · El Backpacker · Bed 1','02 · El Backpacker · Bed 6']);
    const verification=verificationBedList(queue('13:30'),work,new Set(['bed3']),at('13:30'));
    expect(verification.map(item=>item.roomName)).toEqual(sheet?.beds.map(label=>label.split(' · ').at(-1)));
    f.queue.mockResolvedValue({...queue('11:05'),turnover:[]});
    vi.setSystemTime(at('11:05'));await captureTurnoverSheet();
    expect(await readTurnoverSheet(date)).toEqual(sheet);expect(f.save).toHaveBeenCalledTimes(1);
});
it('never saves a stale source as an empty sheet and retries when the source recovers',async()=>{
    f.queue.mockResolvedValueOnce({...queue('10:45'),turnover:[]});await expect(captureTurnoverSheet()).rejects.toThrow();
    expect(await readTurnoverSheet(date)).toBeNull();expect(await captureTurnoverSheet()).toBe('SAVED');
});
it.each(['10:59','13:30'])('does not capture at %s',async(time)=>{
    vi.setSystemTime(at(time));expect(await captureTurnoverSheet()).toBe('NOT_DUE');expect(f.queue).not.toHaveBeenCalled();
});

it('places a later checkout in numeric room and bed order for printing and verification',async()=>{
    const upper=bed(11,{houseRoomNumber:10,dueAt:'09:00'}), earlier=bed(10,{dueAt:'10:00'}), added=bed(2,{dueAt:'15:00'});
    f.queue.mockResolvedValue({...queue('11:00'),turnover:[upper,earlier]});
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
