import {it,expect} from 'vitest';
import {bedEntryHold} from '@/domain/room-physical-state';
import {stayoverConditionSources} from '@/domain/stayover-condition';

const apapacho='8335835769864192';
it('ignores only the unused Cloudbeds DND flag at Apapacho',()=>{
 const unit={doNotDisturb:true};
 expect(bedEntryHold(unit,apapacho)).toBeUndefined();
 expect(bedEntryHold(unit,'other')).toBe('Do Not Disturb');
 expect(bedEntryHold(unit,undefined)).toBe('Do Not Disturb');
 expect(bedEntryHold({...unit,refusedService:true},apapacho)).toBe('Service refused');
 expect(bedEntryHold({...unit,blockKnown:false},apapacho)).toBe('Block status unknown');
 expect(unit.doNotDisturb).toBe(true);
});

it('keeps the original source for an occupied stayover without raising a DND exception',()=>{
 const unit={roomID:'A',roomName:'02 - bed 5',roomOccupied:true,roomCondition:'dirty',roomBlocked:false,doNotDisturb:true,refusedService:true};
 const stay={...unit,reservationID:'sample',guestName:'Example',assignedRooms:[unit],checkIn:'2026-12-10',checkOut:'2026-12-15'};
 const observation=(id:string)=>stayoverConditionSources([stay],[unit],'2026-12-14',id)[0];
 expect(observation(apapacho)).toMatchObject({roomOccupied:true,doNotDisturb:null,refusedService:true});
 expect(observation('other').doNotDisturb).toBe(true);
 expect(unit.doNotDisturb).toBe(true);
});
