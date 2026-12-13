import {it,expect} from 'vitest';
import {cloudbedsActivity} from '@/domain/cloudbeds-activity';
import {mergeCloudbedsTodaySnapshots} from '@/server/cloudbeds-departures';
import type {CloudbedsTodaySnapshot as Snapshot} from '@/server/cloudbeds';

const date='2026-12-11';
const source=(time:string,blocked=false,day=date)=>{
 const asOf=day+'T'+time+':00-06:00';
 const units=['empty','held'].map(roomID=>({roomID,roomName:roomID,roomOccupied:false,roomBlocked:roomID==='held'&&blocked}));
 return {date:day,asOf,property:{id:'8335835769864192'},housekeeping:units,counts:{housekeepingAvailable:true},
  inHouse:[],departures:[],arrivals:[],activity:cloudbedsActivity(day,[],[],[],[])} as unknown as Snapshot;
};
it('persists mid-day checkout evidence and actual block release through refresh, then resets by date',()=>{
 const first=source('05:00',true);
 first.activity!.checkoutUnitIds=['checkout'];
 const a=mergeCloudbedsTodaySnapshots(null,first);
 expect(a.turnoverDay).toEqual({due:['checkout'],blocked:['held'],overnight:['empty'],unblocked:[]});
 const b=mergeCloudbedsTodaySnapshots(a,source('11:00',true));
 const c=mergeCloudbedsTodaySnapshots(b,source('11:05'));
 const d=mergeCloudbedsTodaySnapshots(c,source('14:15'));
 expect(d.turnoverDay).toEqual({due:['checkout'],blocked:[],overnight:['empty'],unblocked:['held']});
 expect(mergeCloudbedsTodaySnapshots(d,source('11:00',false,'2026-12-12')).turnoverDay)
   .toEqual({due:[],overnight:[],blocked:[],unblocked:[]});
});
it('does not infer a lifted block from a failed, partial or ambiguous refresh',()=>{
 const prior=mergeCloudbedsTodaySnapshots(null,source('10:50',true));
 const failed=source('11:00');failed.counts.housekeepingAvailable=false;failed.housekeeping=[];
 const missing=mergeCloudbedsTodaySnapshots(prior,failed);
 expect(missing.turnoverDay?.unblocked).toEqual([]);
 const ambiguous=source('11:05');ambiguous.housekeeping[1].blockKnown=false;
 const partial=mergeCloudbedsTodaySnapshots(missing,ambiguous);
 expect(partial.turnoverDay?.unblocked).toEqual([]);
 expect(mergeCloudbedsTodaySnapshots(partial,source('11:10')).turnoverDay?.unblocked).toEqual(['held']);
});
it('drops condition checks when occupied and does not carry evidence between properties',()=>{
 const first=mergeCloudbedsTodaySnapshots(null,source('06:20',true));
 const second=source('11:00');second.housekeeping.forEach(u=>u.roomOccupied=true);
 expect(mergeCloudbedsTodaySnapshots(first,second).turnoverDay).toMatchObject({unblocked:[],overnight:[]});
 first.property.id='other';
 expect(mergeCloudbedsTodaySnapshots(first,source('11:00')).turnoverDay).toMatchObject({unblocked:[],overnight:[]});
});
it('distinguishes actual checkout, pending departure, unused allocation and cancellation per physical segment',()=>{
 const rooms=['checked_out','in_house','not_checked_in','cancelled','no_show'].map((roomStatus,i)=>({
    roomID:'unit'+i,roomStatus,roomCheckIn:'2026-12-10',roomCheckOut:date,reservationRoomID:String(i),adults:1,children:0}));
 const x=cloudbedsActivity(date,[],[{reservationID:'split',rooms}],[],[]);
 expect(x.checkoutUnitIds?.sort()).toEqual(['unit0','unit1']);
 expect(x.unusedDepartureUnitIds).toEqual(['unit2']);
});
