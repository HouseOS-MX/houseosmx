import {expect,it} from 'vitest';
import type {MaintenanceTicket} from '@/domain/tools';
import {closedMaintenanceMonths} from '@/domain/maintenance-archive';
import {attributeHumanWrite} from '@/server/human-attribution-writer';

const ticket=(id:string,status:MaintenanceTicket['status'],closedAt?:string)=>({id,status,closedAt} as MaintenanceTicket);
it('groups closed tickets by local closing month and keeps older years separate',()=>{
 const groups=closedMaintenanceMonths([
  ticket('a','CLOSED','2026-12-01T04:30:00Z'),ticket('b','CLOSED','2026-11-02T12:00:00Z'),
  ticket('c','CLOSED','2025-11-02T12:00:00Z'),ticket('old','CLOSED'),ticket('active','VERIFIED')
 ]);
 expect(groups.map(g=>[g.year,g.label,g.tickets.map(t=>t.id)])).toEqual([
  ['2026','November',['a','b']],['2025','November',['c']],['','Month unknown',['old']]
 ]);
});
it('records the actual closure transition and clears it on reopening',()=>{
 const actor={actorUserId:'staff',actorName:'Staff',actorUserCode:'01',actorRole:'Owner'};
 const save=(prior:MaintenanceTicket,next:MaintenanceTicket)=>{
  const result=attributeHumanWrite('tools',{maintenanceTickets:[prior]},{maintenanceTickets:[next]},actor) as {maintenanceTickets:MaintenanceTicket[]};
  return result.maintenanceTickets[0];
 };
 const closed=save(ticket('t','VERIFIED'),ticket('t','CLOSED'));
 expect(Date.parse(closed.closedAt!)).toBeGreaterThan(0);
 expect(save(closed,{...closed,closedAt:undefined}).closedAt).toBe(closed.closedAt);
 expect(save(closed,{...closed,status:'DIAGNOSING'}).closedAt).toBeUndefined();
 expect(save(ticket('old','CLOSED'),ticket('old','CLOSED')).closedAt).toBeUndefined();
});
