import {expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {RoomBedSummary} from '@/components/RoomBedSummary';
import {overviewRoomMap,displayRoomMap} from '@/domain/overview-room-map';
import {createTurnoverAcceptanceRecord,TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import type {CloudbedsWorkState} from '@/domain/cloudbeds-work';
const date='2026-12-02',now=Date.parse(date+'T20:00:00Z');
const proof=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(x=>x.id),'Synthetic inspector',new Date(now).toISOString());
const work:Record<string,CloudbedsWorkState>={'turnover-2026-12-02-a':{status:'VERIFIED',acceptance:proof,evidence:[]}};
function read(day?:{date:string;work:Record<string,CloudbedsWorkState>}){
 const housekeeping=['a','b'].map((roomID,i)=>({roomID,roomName:'02 - bed '+(i+1),roomCondition:'clean',roomOccupied:!i,roomBlocked:Boolean(i)}));
 return overviewRoomMap({housekeeping},[],{},{},new Set(['a']),{verifiedOnly:true,inspectionDay:day,now}).find(row=>row.room.id==='room-2')!;
}
it('shows who occupies each bed independently of a completed inspection after it leaves the queue',()=>{
 const row=read({date,work});expect(row.beds.map(b=>[b.name,b.occupancy,b.verified])).toEqual([['Bed 1','OCCUPIED',true],['Bed 2','VACANT',false]]);
 const ui=renderToStaticMarkup(<RoomBedSummary room={row.room} beds={row.beds} hold={row.readinessLabel}/>);
 expect(ui).toContain('1 occupied · 1 vacant');expect(ui).toContain('1/2 verified today');expect(ui).toContain('Beds and holds');
 expect(row.readiness).toBe('BLOCKED');expect(row.readinessLabel).toContain('1 Cloudbeds block');
});
it('withholds verification without the exact day, saved checklist and current source',()=>{
 expect(read().beds[0].verified).toBeNull();expect(read({date:'2026-12-03',work}).beds[0].verified).toBe(false);
 expect(read({date,work:{'turnover-2026-12-02-a':{status:'VERIFIED',evidence:[]}}}).beds[0].verified).toBe(false);
 const expired=displayRoomMap({state:'UNAVAILABLE',data:[read({date,work})],asOf:null},now).find(row=>row.room.id==='room-2')!;
 expect(expired.beds).toEqual([]);
});
