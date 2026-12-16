import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {ToolsState} from '@/domain/tools';
import {saveResponsibilityDefinition,type ResponsibilityInput} from '@/domain/schedule-responsibility-definitions';
import {addDatedShift,changeResponsibilityTimes,responsibilityAssignments,assignResponsibility,ensureOperatingWeek,operatingWeek} from '@/domain/schedule-responsibilities';
import {scheduleDuration,scheduleWeekDates} from '@/domain/schedule-roster';
import {slotOnDate,templateSlotError} from '@/domain/schedule-templates';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
const week='2026-11-09',property='8335835769864192';
const person={id:'SYN-TANYA',name:'Synthetic Management',active:true,phone:'',primaryFunction:'Management' as const,functions:['Management' as const]};
const seed=():ToolsState=>({scheduleStatus:'PUBLISHED',scheduleAssignments:[],schedulePublications:{[week]:{weekStart:week,status:'PUBLISHED',publishedBy:'Original publisher',publishedAt:'2026-11-09T14:00:00Z'}},people:[person],calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
const input=(patch:Partial<ResponsibilityInput>={}):ResponsibilityInput=>({department:'Management',name:'House responsible',start:'12:00',end:'20:00',weekdays:[1,3,4,5,6],weekdayHours:{1:{start:'11:00',end:'19:00'},4:{start:'11:00',end:'19:00'}},effectiveFrom:week,oneDay:false,active:true,...patch});
const add=(s:ToolsState=ensureOperatingWeek(ensureOperatingWeek(seed(),week),'2026-11-16'),patch:Partial<ResponsibilityInput>={},development=true)=>saveResponsibilityDefinition(s,input(patch),()=> 'RSP-SYN-HOUSE',development);
const profile={id:'synthetic-owner',label:'Owner',mode:'USER' as const,permissions:'ALL' as const,properties:[property]};
const deny=(a:ToolsState,b:ToolsState,development=true,p=profile)=>sharedToolsDenial(a,b,p,{id:'synthetic-owner',displayName:'Synthetic Owner',userCode:'99'},property,undefined,development);
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime('2026-11-11T16:00:00Z');});afterEach(()=>vi.useRealTimers());
it.each(['2026-11-10','2026-11-15'])('adds a dated shift on %s and keeps the published pattern and other weeks intact',date=>{
 const before=add(), id='RSP-SYN-HOUSE';
 const next=addDatedShift(before,week,id,date,'21:00','06:00',person.id,()=> 'EXTRA');
 expect(deny(before,next)).toBeNull();
 if(date==='2026-11-10')expect(deny(before,next,false)).toBeTruthy();
 const saved=JSON.parse(JSON.stringify(next)) as ToolsState;
 const snap=operatingWeek(saved,week),slot=snap.slots.find(row=>row.id===id)!;
 expect(responsibilityAssignments(saved,snap,slot,date)).toMatchObject([{id:'EXTRA',personId:person.id,start:'21:00',end:'06:00',status:'PUBLISHED'}]);
 expect(snap.slots).toEqual(operatingWeek(before,week).slots);
 expect(saved.schedulePublications).toEqual(before.schedulePublications);
 expect(operatingWeek(saved,'2026-11-16')).toEqual(operatingWeek(before,'2026-11-16'));
 expect(saved.scheduleResponsibilityDefinitions).toEqual(before.scheduleResponsibilityDefinitions);
 expect(()=>addDatedShift(saved,week,id,date,'09:00','17:00',person.id,()=> 'DUPLICATE')).toThrow();
 expect(deny(before,{...next,scheduleAssignments:[]})).toBeTruthy();
});
it('does not save partial hours, an ineligible person, overlaps or a different week',()=>{
 const state=add(), id='RSP-SYN-HOUSE',date='2026-11-15';
 for(const [d,start,end,p] of [[date,'09:00','09:00',person.id],[date,'','17:00',person.id],[date,'09:00','17:00','unknown'],['2026-11-22','09:00','17:00',person.id]])
  expect(()=>addDatedShift(state,week,id,d,start,end,p,()=> 'EXTRA')).toThrow();
 const overnight=assignResponsibility(state,week,id,'2026-11-14',person.id,()=> 'EXISTING');
 const late=changeResponsibilityTimes(overnight,week,id,'2026-11-14','21:00','05:00');
 expect(()=>addDatedShift(late,week,id,date,'04:00','12:00',person.id,()=> 'CONFLICT')).toThrow();
 expect(late.scheduleAssignments).toHaveLength(1);
 expect(operatingWeek(late,week).overrides[id+':'+date]).toBeUndefined();
});
it('adds one new current-week Management position only with canonical DEVELOPMENT capability and preserves every existing week field',()=>{
 const before=ensureOperatingWeek(ensureOperatingWeek(seed(),week),'2026-11-16');expect(()=>add(before,{},false)).toThrow(/Monday/);const out=add(before);expect(deny(before,out)).toBeNull();expect(deny(before,out,false)).toMatch(/Monday/);
 expect(out.scheduleAssignments).toEqual(before.scheduleAssignments);expect(out.schedulePublications).toEqual(before.schedulePublications);expect(out.people).toEqual(before.people);
 for(const old of before.scheduleTemplateWeeks!){const now=out.scheduleTemplateWeeks!.find(w=>w.id===old.id)!;expect(now.slots.slice(0,-1)).toEqual(old.slots);expect({...now,slots:old.slots}).toEqual(old);}
 expect(operatingWeek(out,'2026-11-02').slots.some(s=>s.id==='RSP-SYN-HOUSE')).toBe(false);
});
it('retains the weekday hours in every future week without fabricating assignments or attendance',()=>{
 const out=add();for(const target of [week,'2026-11-16','2026-12-07','2027-01-04']){const w=operatingWeek(out,target),slot=w.slots.find(s=>s.id==='RSP-SYN-HOUSE')!;expect(slot.weekdays).toEqual([1,3,4,5,6]);for(const date of scheduleWeekDates(target)){const day=new Date(date+'T12:00:00Z').getUTCDay();if(!slot.weekdays.includes(day))continue;expect(slotOnDate(w,slot,date)).toMatchObject([1,4].includes(day)?{start:'11:00',end:'19:00'}:{start:'12:00',end:'20:00'});}}
 expect(out.scheduleAssignments).toEqual([]);expect(operatingWeek(out,'2026-11-23').overrides).toEqual({});
});
it('creates exact first and next supported weeks: five explicit shifts/40 hours each, no Tuesday/Sunday or duplicate seat',()=>{
 let s=add();for(const target of [week,'2026-11-16'])for(const date of scheduleWeekDates(target)){if([0,2].includes(new Date(date+'T12:00:00Z').getUTCDay()))continue;const before=s;s=assignResponsibility(s,target,'RSP-SYN-HOUSE',date,person.id,()=> 'SYN-'+date);expect(deny(before,s)).toBeNull();}
 const readback=JSON.parse(JSON.stringify(s)) as ToolsState;for(const target of [week,'2026-11-16']){const rows=readback.scheduleAssignments.filter(r=>scheduleWeekDates(target).includes(r.date));expect(rows).toHaveLength(5);expect(rows.reduce((n,r)=>n+scheduleDuration(r)!/60,0)).toBe(40);expect(rows.every(r=>r.status===(target===week?'PUBLISHED':'DRAFT'))).toBe(true);}
 expect(()=>assignResponsibility(readback,week,'RSP-SYN-HOUSE',week,person.id,()=> 'SYN-DUPLICATE')).toThrow(/already/);expect(readback.scheduleAssignments.some(r=>r.date>='2026-11-23')).toBe(false);
});
it.each([{department:'Front Desk'},{department:'Bar'},{department:'Activities'},{effectiveFrom:'2026-11-02'}])('does not widen other current-week functions or old weeks %j',patch=>{expect(()=>add(undefined,{weekdayHours:undefined,...patch} as any)).toThrow(/Monday/);});
it('does not allow a current-week rewrite of an existing position or bundle unrelated changes',()=>{const before=add(),prior=before.scheduleResponsibilityDefinitions![0];expect(()=>add(before,{responsibilityId:prior.responsibilityId,expectedRevision:1})).toThrow(/Monday/);expect(deny(ensureOperatingWeek(ensureOperatingWeek(seed(),week),'2026-11-16'),{...before,people:[]})).toMatch(/setup cannot change/);});
it('preserves immutable mismatched saved definitions rather than reconstructing them wholesale',()=>{const s=ensureOperatingWeek(seed(),week);s.scheduleTemplateWeeks![0].slots[0].name='Independently pinned';expect(()=>add(s)).toThrow(/Saved week definitions differ/);});
it.each([null,[],{2:{start:'11:00',end:'19:00'}},{1:{start:'25:00',end:'19:00'}},{1:{start:'11:00',end:'11:00'}},{1:{start:'11:00',end:'19:00',actor:'forged'}}])('rejects malformed/unscheduled weekday-hours %j',weekdayHours=>{expect(()=>add(undefined,{weekdayHours} as any)).toThrow(/weekday/i);});
it('keeps ordinary slots unchanged and makes a dated override stronger than weekly hours',()=>{const s=add(),w=operatingWeek(s,week),slot=w.slots.at(-1)!;expect(templateSlotError({...slot,department:'Bar'})).toMatch(/Management/);expect(slotOnDate({...w,overrides:{[slot.id+':'+week]:{start:'10:00',end:'18:00'}}},slot,week)).toMatchObject({start:'10:00',end:'18:00'});});
