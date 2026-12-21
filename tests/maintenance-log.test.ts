import {describe,it,expect} from 'vitest';
import type {MaintenanceTicket} from '@/domain/tools';
import {canReadMaintenanceLog,maintenanceCsv,selectRepairs,reportDay,routeLabel,statusLabel,type LogFilter} from '@/domain/maintenance-log';
import {masterAccessProfile} from '@/config/access/permissions';

const filters:LogFilter={from:'',to:'',status:'ALL',route:'ALL'};
const ticket:MaintenanceTicket={id:'a',title:'Replace lock',area:'Lobby',status:'OPEN',reportedAt:'2026-12-20T05:30:00Z',due:'Immediate',owner:'Maintenance',severity:'CRITICAL',detail:'Broken',problemClass:'Other',evidence:[]};
const escalated:MaintenanceTicket={...ticket,id:'b',repairRoute:'ESCALATE',reportedAt:'2026-12-20T06:00:00Z'};
const archived:MaintenanceTicket={...ticket,id:'c',repairRoute:'IN_HOUSE',ownerClosure:{at:'2026-12-21T06:00:00Z',name:'Owner',userId:'owner'}};
const rows=[ticket,escalated,archived];

describe('maintenance log',()=>{
 it('projects four stages without altering previous repair records',()=>{
  const legacy:MaintenanceTicket={...ticket,status:'DIAGNOSING'};
  expect(statusLabel(legacy)).toBe('Open');
  expect(statusLabel({...legacy,assignedPersonId:'worker'})).toBe('Assigned');
  expect(statusLabel({...ticket,status:'SUBMITTED'})).toBe('Completed');
  expect(statusLabel({...ticket,status:'VERIFIED'})).toBe('Completed');
  expect(statusLabel({...ticket,status:'CLOSED'})).toBe('Verified and closed');
  expect(maintenanceCsv(selectRepairs([legacy],filters))).not.toContain('Diagnosing');
  expect(legacy.status).toBe('DIAGNOSING');
 });
 it('uses the reported Mexico City date and includes both boundaries',()=>{
  expect(reportDay('2026-12-20')).toBe('2026-12-20');
  expect(selectRepairs(rows,{...filters,from:'2026-12-19',to:'2026-12-19'}).map(x=>x.ticket.id)).toEqual(['a','c']);
  expect(selectRepairs(rows,{...filters,from:'2026-12-19',to:'2026-12-20'})[0].ticket).toBe(escalated);
  expect(selectRepairs([{...ticket,reportedAt:'invalid'}],{...filters,to:'2027-01-01'})).toHaveLength(0);
 });
 it('filters closed repairs by local closure day and preserves both dates in the export',()=>{
  const verified:MaintenanceTicket={...ticket,status:'CLOSED',closedAt:'2026-12-21T05:59:59Z'};
  const unknown:MaintenanceTicket={...verified,id:'unknown',closedAt:undefined};
  const closed:LogFilter={...filters,status:'CLOSED'};
  const history=[ticket,unknown,verified,archived];
  expect(selectRepairs(history,closed).map(r=>r.day)).toEqual(['2026-12-21','2026-12-20','']);
  const day=(date:string)=>selectRepairs(history,{...closed,from:date,to:date});
  expect(day('2026-12-19')).toHaveLength(0);
  expect(day('2026-12-20').map(r=>r.ticket)).toEqual([verified]);
  expect(day('2026-12-21').map(r=>r.ticket)).toEqual([archived]);
  expect(maintenanceCsv(day('2026-12-20')).split('\r\n')[1]).toMatch(/^"a","2026-12-19",.*,"2026-12-20"$/);
  expect(selectRepairs(history,{...closed,to:'2026-12-31'})).toHaveLength(2);
 });
 it('keeps owner closures distinct from verified repairs, without inferring a route',()=>{
  expect(routeLabel(ticket)).toBe('Needs decision');
  expect(routeLabel({...ticket,status:'CLOSED'})).toBe('Not recorded');
  expect(statusLabel(archived)).toBe('Closed without verification');
  expect(statusLabel({...archived,status:'CLOSED'})).toBe('Verified and closed');
  expect(selectRepairs(rows,{...filters,status:'CLOSED'})[0].ticket).toBe(archived);
  expect(selectRepairs(rows,{...filters,status:'OPEN',route:'ESCALATE'}).map(x=>x.ticket)).toEqual([escalated]);
  expect(selectRepairs(rows,{...filters,route:'NONE'}).map(x=>x.ticket)).toEqual([ticket]);
 });
 it('exports only matching rows, escapes quotes and neutralizes spreadsheet formulas',()=>{
  const csv=maintenanceCsv(selectRepairs([...rows,{...escalated,title:' =1,"test"',area:'@command'}],{...filters,route:'ESCALATE'}));
  expect(csv).toContain("' =1,\"\"test\"\"");
  expect(csv).toContain("'@command");
  expect(csv).not.toContain('Closed without verification');
 });
 it('requires both Maintenance and report access',()=>{
  expect(canReadMaintenanceLog(masterAccessProfile)).toBe(true);
  expect(canReadMaintenanceLog({...masterAccessProfile,permissions:['TOOLS_REPORTS','MAINTENANCE_VIEW']})).toBe(false);
  expect(canReadMaintenanceLog({...masterAccessProfile,permissions:['TOOLS_REPORTS','REPORT_MAINTENANCE_VIEW']})).toBe(false);
 });
});
