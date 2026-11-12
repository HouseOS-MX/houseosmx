import {expect,it} from 'vitest';
import {departureQueuePresentation,partitionDepartureQueue} from '@/domain/front-desk-queue-presentation';
import type {CloudbedsWorkItem} from '@/domain/cloudbeds-work';
const date='2026-11-12';
const item:CloudbedsWorkItem={id:`departure-reconcile-${date}-SYNTHETIC:123-3`,kind:'RECONCILE',readinessReason:'DEPARTURE',reservationID:'SYNTHETIC',guestName:'Synthetic Guest',roomID:'123-3',roomName:'25 - bed 3',units:1,priority:'UNASSIGNED',ownerFunction:'Front Desk',dueAt:'Resolve now',outcome:'Confirm departure',evidence:'Synthetic current departure',workReleased:false,mappingConfidence:'EXACT_LABEL'};
const at=(clock:string)=>new Date(`${date}T${clock}:00-06:00`);
it.each(['08:20','10:59'])('does not call the due-today departure overdue at %s CDMX',clock=>{
 const before=JSON.stringify(item);expect(departureQueuePresentation(item,date,at(clock)).dueAt).toBe('Await checkout · 11:00');expect(JSON.stringify(item)).toBe(before);
});
it.each(['11:00','12:00'])('preserves the genuine departure warning at %s CDMX',clock=>expect(departureQueuePresentation(item,date,at(clock))).toEqual({dueAt:item.dueAt,outcome:item.outcome}));
it('honors an existing approved later checkout without releasing Cleaning',()=>{
 const late={...item,departureReleaseMinute:13*60};expect(departureQueuePresentation(late,date,at('11:30')).dueAt).toBe('Await checkout · 13:00');expect(departureQueuePresentation(late,date,at('13:00')).dueAt).toBe('Resolve now');expect(late.workReleased).toBe(false);
});
it.each([{readinessReason:'OCCUPANCY_CONFLICT'},{mappingConfidence:'UNMAPPED'},{workReleased:true},{kind:'TURNOVER'},{id:'unrelated'}] as Partial<CloudbedsWorkItem>[])('never demotes a different source warning %j',patch=>expect(departureQueuePresentation({...item,...patch},date,at('08:20'))).toEqual({dueAt:item.dueAt,outcome:item.outcome}));
it('does not redate historical evidence or assume an invalid clock is current',()=>{
 expect(departureQueuePresentation(item,'2026-11-11',at('08:20')).dueAt).toBe('Resolve now');expect(departureQueuePresentation(item,date,new Date('invalid')).dueAt).toBe('Resolve now');
});
it('partitions upcoming rows away from actionable conflicts without changing or losing a source row',()=>{
 const conflict={...item,id:'conflict',readinessReason:'OCCUPANCY_CONFLICT' as const};
 const late={...item,id:`departure-reconcile-${date}-LATE:123-4`};
 const rows=[item,conflict,late],before=JSON.stringify(rows),morning=partitionDepartureQueue(rows,date,at('08:20'));
 expect(morning.upcoming).toEqual([item,late]);expect(morning.actionable).toEqual([conflict]);expect(morning.nextCheckout).toBe('11:00');
 expect(partitionDepartureQueue(rows,date,at('11:00'))).toMatchObject({upcoming:[],actionable:rows,nextCheckout:null});expect(JSON.stringify(rows)).toBe(before);
});
