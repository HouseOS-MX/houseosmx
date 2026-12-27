import {housekeepingPositions,housekeepingSuggestion,housekeepingColumns} from '@/domain/schedule-housekeeping';
import {columnSlot} from '@/domain/schedule-columns';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {ToolsState} from '@/domain/tools';
import type {AccessProfile,Permission} from '@/config/access/permissions';
import {saveResponsibilityDefinition,type ResponsibilityInput} from '@/domain/schedule-responsibility-definitions';
import {assignResponsibility,changeResponsibilityTimes,ensureOperatingWeek,operatingWeek} from '@/domain/schedule-responsibilities';
import {scheduleDuration,scheduleWeekDates} from '@/domain/schedule-roster';
import {scheduleCoverageForWeek,slotOnDate,templateWeekError} from '@/domain/schedule-templates';
import {scheduleChanges,applyScheduleChanges} from '@/domain/schedule-write';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';

const week='2026-11-09',property='8335835769864192';
const profile=(permissions:Permission[]|'ALL'='ALL',properties=[property]):AccessProfile=>({id:'SYN-manager',label:'Manager',mode:'USER',permissions,properties});
const denial=(a:ToolsState,b:ToolsState,p=profile())=>sharedToolsDenial(a,b,p,{id:'SYN-manager',displayName:'Synthetic Manager',userCode:'1'});
const seed=():ToolsState=>({scheduleStatus:'PUBLISHED',scheduleAssignments:[],schedulePublications:{[week]:{weekStart:week,status:'PUBLISHED',publishedAt:'2026-11-09T14:00:00Z',publishedBy:'Synthetic Manager'}},people:Array.from({length:5},(_,i)=>({id:'SYN-P'+i,name:'Synthetic Cleaner '+i,phone:'',active:true,primaryFunction:'Cleaning',functions:['Cleaning']})),calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
const input=(i=0,patch:Partial<ResponsibilityInput>={}):ResponsibilityInput=>({department:'Cleaning',name:'Housekeeping '+(i+1),start:'',end:'',weekdays:[0,1,2,3,4,5,6],effectiveFrom:week,oneDay:false,active:true,dailyHours:true,...patch});
const add=(s:ToolsState,i=0,p:Partial<ResponsibilityInput>={})=>saveResponsibilityDefinition(s,input(i,p),()=>`RSP-HK-${i}`);
const plan:(string|null)[][]=[
 ['08-16','10-14',null,'11-19','09-17','08-16','10-18'],
 ['09-17','09-17','09-17','10-14',null,'09-17','09-17'],
 ['10-14',null,'08-16','08-16','08-16','08-16','08-16'],
 [null,'10-18','11-19','10-18','10-18','10-18','10-14'],
 ['11-19','11-19','10-14',null,'11-19','11-19','11-19']
];
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-09T18:00:00Z'));});
afterEach(()=>vi.useRealTimers());

it('reproduces the released current-week gate and allows only a new blank Cleaning position through existing management authority',()=>{
 const before=ensureOperatingWeek(seed(),week),original=structuredClone(before);
 expect(()=>add(before,0,{dailyHours:undefined,start:'08:00',end:'16:00'})).toThrow(/Monday/);
 const after=add(before);expect(denial(before,after,profile(['SCHEDULE_TEMPLATE_MANAGE']))).toBeNull();
 expect(after.scheduleTemplateWeeks![0].slots.slice(0,-1)).toEqual(before.scheduleTemplateWeeks![0].slots);
 expect(after.schedulePublications).toEqual(before.schedulePublications);expect(after.scheduleAssignments).toEqual(before.scheduleAssignments);expect(before).toEqual(original);
});
it('five permanent positions round-trip, remain absent in older weeks and have blank future hours without any automatic assignments',()=>{
 let s=ensureOperatingWeek(seed(),week);for(let i=0;i<5;i++)s=add(s,i);
 const reloaded=JSON.parse(JSON.stringify(s)) as ToolsState,current=operatingWeek(reloaded,week),future=operatingWeek(reloaded,'2026-11-16');
 expect(current.slots.filter(r=>r.department==='Cleaning')).toHaveLength(5);expect(future.slots.filter(r=>r.department==='Cleaning')).toHaveLength(5);
 expect(operatingWeek(reloaded,'2026-11-02').slots.some(r=>r.department==='Cleaning')).toBe(false);
 for(const slot of future.slots.filter(r=>r.dailyHours))for(const date of scheduleWeekDates('2026-11-16'))expect(slotOnDate(future,slot,date)).toMatchObject({start:'',end:''});
 expect(reloaded.scheduleAssignments).toEqual([]);expect(templateWeekError(current)).toBeNull();
 expect(scheduleCoverageForWeek(reloaded,week).some(r=>r.department==='Cleaning')).toBe(false);
});
it('persists the reviewed 30 shifts, 220 hours, five Apoyo and five unscheduled rest days without copying them into the following week',()=>{
 let s=ensureOperatingWeek(seed(),week);for(let i=0;i<5;i++)s=add(s,i);const dates=scheduleWeekDates(week);
 for(let i=0;i<5;i++)for(let day=0;day<7;day++){
  const cell=plan[i][day];if(!cell)continue;const [start,end]=cell.split('-').map(v=>v+':00'),before=s;
  s=changeResponsibilityTimes(s,week,`RSP-HK-${i}`,dates[day],start,end);expect(denial(before,s)).toBeNull();
  const timed=s;s=assignResponsibility(s,week,`RSP-HK-${i}`,dates[day],`SYN-P${i}`,()=>`SYN-shift-${i}-${day}`);expect(denial(timed,s)).toBeNull();
  if(cell==='10-14')s={...s,scheduleAssignments:s.scheduleAssignments.map(r=>r.id===`SYN-shift-${i}-${day}`?{...r,notes:'Apoyo'}:r)};
 }
 const out=JSON.parse(JSON.stringify(s)) as ToolsState;expect(out.scheduleAssignments).toHaveLength(30);
 expect(out.scheduleAssignments.reduce((sum,r)=>sum+scheduleDuration(r)!/60,0)).toBe(220);expect(out.scheduleAssignments.filter(r=>r.notes==='Apoyo')).toHaveLength(5);
 expect(plan.flat().filter(r=>r===null)).toHaveLength(5);expect(out.schedulePublications).toEqual(seed().schedulePublications);
 expect(operatingWeek(out,'2026-11-16').overrides).toEqual({});expect(out.scheduleAssignments.some(r=>r.date>'2026-11-15')).toBe(false);
 expect(out.scheduleTemplateWeeks![0].slots.filter(r=>r.dailyHours)).toHaveLength(5);
});
it('refuses assignment before explicit dated hours and allows Night staff but rejects overlaps',()=>{
 const blank=add(ensureOperatingWeek(seed(),week));expect(()=>assignResponsibility(blank,week,'RSP-HK-0',week,'SYN-P0',()=> 'SYN-shift')).toThrow(/Set this date/);
 const timed=changeResponsibilityTimes(blank,week,'RSP-HK-0',week,'08:00','16:00');
 expect(assignResponsibility({...timed,people:timed.people.map(p=>({...p,primaryFunction:'Night',functions:['Night']}))},week,'RSP-HK-0',week,'SYN-P0',()=> 'SYN-shift').scheduleAssignments).toContainEqual(expect.objectContaining({personId:'SYN-P0',function:'Cleaning'}));
 const assigned=assignResponsibility(timed,week,'RSP-HK-0',week,'SYN-P0',()=> 'SYN-shift');
 const two=changeResponsibilityTimes(add(assigned,1),week,'RSP-HK-1',week,'09:00','17:00');expect(()=>assignResponsibility(two,week,'RSP-HK-1',week,'SYN-P0',()=> 'SYN-other')).toThrow(/overlaps/);
});
it.each(([[],['SHIFT_EDIT'],['SHIFT_EDIT','SHIFT_CREATE','SHIFT_ASSIGN']] as Permission[][]).map(permissions=>({permissions})))('does not grant setup authority through shift permissions $permissions',({permissions})=>{
 const before=ensureOperatingWeek(seed(),week);expect(denial(before,add(before),profile(permissions))).toMatch(/SCHEDULE_TEMPLATE_MANAGE/);
});
it('keeps property, revision, historical hours and immutable policy boundaries',()=>{
 const before=ensureOperatingWeek(seed(),week),defined=add(before),prior=defined.scheduleResponsibilityDefinitions![0];
 expect(denial(before,defined,profile('ALL',['OTHER']))).toMatch(/property/i);
 expect(()=>saveResponsibilityDefinition(defined,input(0,{responsibilityId:prior.responsibilityId,expectedRevision:0}),()=> 'RSP-HK-0')).toThrow(/changed/);
 expect(()=>add(before,0,{effectiveFrom:'2026-11-02'})).toThrow(/Monday/);
 expect(()=>add(before,0,{department:'Bar'})).toThrow(/Cleaning/);
 expect(()=>saveResponsibilityDefinition(defined,input(0,{responsibilityId:prior.responsibilityId,expectedRevision:1,dailyHours:undefined,start:'08:00',end:'16:00',effectiveFrom:'2026-11-16'}),()=> 'RSP-HK-0')).toThrow(/policy/);
 vi.setSystemTime('2026-11-10T18:00:00Z');const retro=changeResponsibilityTimes(defined,week,'RSP-HK-0',week,'08:00','16:00');expect(denial(defined,retro)).toMatch(/Historical daily hours/);
});
it('retains per-record concurrency protection and rejects attempts to bundle unrelated data with setup',()=>{
 const before=ensureOperatingWeek(seed(),week),defined=add(before),changes=scheduleChanges(before,defined);expect(applyScheduleChanges(before,changes)).toEqual(defined);
 expect(()=>applyScheduleChanges(defined,changes)).toThrow(/changed/);
 expect(denial(before,{...defined,calendarEvents:[{id:'forged'} as never]})).toMatch(/setup cannot change/);
});

it('repeats only the usual hours, keeping each dated choice, two Saturday seats and all saved exceptions independent',()=>{
 let s=ensureOperatingWeek(seed(),week);
 housekeepingPositions.forEach((id,i)=>{s=saveResponsibilityDefinition(s,input(i),()=>id);});
 const original=structuredClone(s);
 for(const monday of ['2026-12-28','2027-01-04']){
  const snap=operatingWeek(s,monday), dates=scheduleWeekDates(monday);
  const columns=housekeepingColumns(snap.slots.filter(r=>r.dailyHours).map(slot=>({key:slot.id,name:slot.name,department:slot.department,slot})),snap,dates);
  expect(columns.map(c=>c.name)).toEqual(['08:00–16:00','10:00–18:00 A','10:00–18:00 B','09:00–17:00','11:00–19:00','10:00–14:00']);
  const rows=dates.map(date=>columns.map(c=>{
   const slot=columnSlot(c,date);
   if(!slot)return '';
   const {start,end}=housekeepingSuggestion(snap,slot,date)??slotOnDate(snap,slot,date);
   return start?start.slice(0,2)+'-'+end.slice(0,2):'';
  }));
  expect(rows).toEqual([
   ['08-16','','','09-17','11-19','10-14'],
   ['08-16','10-18','','','11-19','10-14'],
   ['08-16','10-18','','09-17','11-19',''],
   ['08-16','','10-18','','11-19','10-14'],
   ['08-16','','10-18','','11-19','10-14'],
   ['08-16','10-18','10-18','','11-19','10-14'],
   ['08-16','10-18','','','11-19','10-14'],
  ]);
  expect(columnSlot(columns[1],dates[5])?.id).not.toEqual(columnSlot(columns[2],dates[5])?.id);
 }
 expect(s).toEqual(original);
 const old=operatingWeek(s,'2026-12-21'),id=housekeepingPositions[0],start='2026-12-28';
 expect(housekeepingSuggestion(old,old.slots.find(r=>r.id===id)!,'2026-12-21')).toBeUndefined();
 const saved=changeResponsibilityTimes(s,start,id,start,'07:30','16:30');
 const reloaded=JSON.parse(JSON.stringify(saved)) as ToolsState;
 expect(reloaded.scheduleAssignments).toEqual([]);
 const dated=operatingWeek(reloaded,start),slot=dated.slots.find(r=>r.id===id)!;
 expect(slotOnDate(dated,slot,start)).toMatchObject({start:'07:30',end:'16:30'});
 expect(housekeepingSuggestion(dated,slot,start)).toBeUndefined();
 expect(slotOnDate(dated,slot,'2026-12-29').start).toBe('');
 const usual=housekeepingSuggestion(dated,slot,'2026-12-29')!;
 expect(usual).toEqual({start:'08:00',end:'16:00'});
 const timed=changeResponsibilityTimes(reloaded,start,id,'2026-12-29',usual.start,usual.end);
 const assigned=assignResponsibility(timed,start,id,'2026-12-29','SYN-P0',()=> 'SYN-choice');
 expect(assigned.scheduleAssignments).toEqual([expect.objectContaining({date:'2026-12-29',personId:'SYN-P0',start:'08:00',end:'16:00'})]);
 expect(denial(reloaded,assigned)).toBeNull();
});
