import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {learningRanges,learningCsv,learningSummary,type LearningReport} from '@/domain/learning-report';
import {briefingKey} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';

const db=vi.hoisted(()=>({user:vi.fn(),profile:vi.fn(),read:vi.fn(),many:vi.fn(),archive:vi.fn(),write:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'session'})})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:db.user,readSharedDocumentFields:db.read,readSharedDocumentFieldsMany:db.many,saveSharedDocument:db.write
}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:db.profile}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:db.archive}));
import {GET} from '@/app/api/reports/learning/route';

const date='2026-12-22',property='8335835769864192',today='2026-12-29';
const read=(q='range=week&date=2026-12-28')=>GET(new Request('https://houseos.invalid/api/reports/learning?'+q));
const profile={properties:[property],permissions:['TOOLS_REPORTS','REPORT_EVENT_VIEW','EVENTS_VIEW']};
const event={id:'a',title:'Karaoke',date,start:'20:00',end:'22:00',location:'Bar',type:'ACTIVITY',status:'PUBLISHED'};
const plan={id:'1',eventId:'a',debrief:{worked:'Great turnout',nextChange:'Earlier setup',improvementOwner:'Event lead'}};
const state={calendarEvents:[event],eventPlans:[plan],guestCases:['secret-guest'],payments:['secret-payment']};
beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-29T18:00:00Z'));
 db.user.mockResolvedValue({role:'Bar'});db.profile.mockResolvedValue(profile);
 db.read.mockResolvedValue({scope:'tools',state});
 db.many.mockResolvedValue(new Map());
});
afterEach(()=>{vi.useRealTimers();expect(db.write).not.toHaveBeenCalled()});

describe('learning windows',()=>{
 it('uses the seven completed dates through the selected day across years',()=>{
   expect(learningRanges('week','2027-01-03','2027-01-05')).toEqual({
     current:{from:'2026-12-28',to:'2027-01-03'},previous:{from:'2026-12-21',to:'2026-12-27'}});
 });
 it('matches month-to-date by elapsed days and uses the full previous month for closed periods',()=>{
   expect(learningRanges('month',date,today)).toEqual({current:{from:'2026-12-01',to:'2026-12-28'},previous:{from:'2026-11-01',to:'2026-11-28'}});
   expect(learningRanges('month','2024-03-01',today).previous.to).toBe('2024-02-29');
   expect(learningRanges('month','2026-01-01',today).previous).toEqual({from:'2025-12-01',to:'2025-12-31'});
 });
 it('rejects invalid and unclosed requests before reading data',async()=>{
   for(const q of ['range=month&date=2026-02-30','range=month&date=2027-01-01','range=week&date='+today,
     'range=year&date='+date,'range=week&date='+date+'&date='+date]){
     expect((await read(q)).status).toBe(400);
   }
   expect(db.read).not.toHaveBeenCalled();
 });
});

describe('learning read access and scope',()=>{
 it('checks session, module and property even for direct requests',async()=>{
   db.user.mockResolvedValueOnce(null);
   expect((await read()).status).toBe(401);
   for(const denied of [null,{...profile,permissions:[]},{...profile,properties:['another']},{...profile,frontDeskOnly:true}]){
     db.profile.mockResolvedValueOnce(denied);expect((await read()).status).toBe(403);
   }
   expect(db.read).not.toHaveBeenCalled();expect(db.archive).not.toHaveBeenCalled();
 });
 it('never sends unrelated documents or restricted summaries',async()=>{
   const r=await read(),report=await r.json() as LearningReport;
   expect(r.headers.get('cache-control')).toContain('no-store');
   expect(report.parts.improvements[0].value).toContain('1/1');
   expect(report.canExport).toBe(false);expect(report.parts.operational).toEqual([]);
   expect(db.archive).not.toHaveBeenCalled();
   expect(JSON.stringify(report)).not.toContain('secret-');
   expect(db.read).toHaveBeenCalledTimes(1);
   db.profile.mockResolvedValueOnce({...profile,permissions:['TOOLS_REPORTS']});
   const limited=await (await read()).json();
   expect(Object.values(limited.parts).flat()).toHaveLength(0);
   expect(db.read).toHaveBeenCalledTimes(1);
 });
 it('uses current training revisions, withholds raw modules and keeps exports scoped',async()=>{
   db.profile.mockResolvedValueOnce({...profile,permissions:['TOOLS_REPORTS','TRAINING_EDIT','STANDARDS_VIEW','REPORT_EXPORT']});
   const module={id:'m',title:'Arrivals',content:['secret-training']};
   const program={id:'v1',status:'PUBLISHED',version:1,seriesId:'a',title:'First',modules:[module]};
   db.read.mockResolvedValueOnce({scope:'tools',state:{standards:[],trainingPrograms:[program,{...program,id:'v2',title:'New',version:2}]}});
   const report=await (await read()).json() as LearningReport;
   expect(report.canExport).toBe(true);
   expect(report.parts.standards[0].value).toMatch(/^1 of 1/);
   expect(JSON.stringify(report)).not.toContain('secret-');
   expect(learningSummary(report)).toContain('Training and published standards');
   report.parts.standards[0].action=' =formula("x")';
   const csv=learningCsv(report);
   expect(csv).toContain("' =formula");expect(csv).not.toContain('secret-');
 });
});

it('matches bar service nights, flags shared nights, respects no go and separates missing coverage',async()=>{
 db.profile.mockResolvedValue({...profile,permissions:[...profile.permissions,'REPORT_FINANCE_VIEW','REPORT_OPERATIONS_VIEW','REPORT_GUEST_VIEW']});
 const second='2026-12-23';
 const order={uuid:'id',total:90,storeUuid:'fff7b098-dea1-435b-9e98-0fbe4ca677df',createdAt:date+'T15:45:00-06:00',status:'FINISHED'};
 const item={itemStatus:'ACTIVE',orderUuid:'id',currencyCode:'MXN',quantity:1,total:90};
 const archive=new Map<string,unknown>([[date,{date,revenue:90,orders:1,itemDetail:{orders:[order],items:[item]}}],
   [second,{date:second,revenue:0,orders:0,itemDetail:{orders:[],items:[]}}]]);
 db.archive.mockResolvedValue(archive);
 const report=await (await read()).json() as LearningReport;
 expect(report.parts.commercial[0].value).toBe('MX$90 · 1/7 nights');
 expect(report.parts.commercial[1].value).toBe('Karaoke · MX$90');
 expect(db.archive).toHaveBeenCalledTimes(1);
 const duplicate={...event,id:'b',title:'Also here'};
 db.read.mockResolvedValue({scope:'tools',state:{...state,calendarEvents:[event,duplicate]}});
 const overlap=await (await read()).json();
 expect(overlap.parts.commercial[1].value).toBe('Also here / Karaoke · MX$90');
 expect(overlap.parts.commercial[1].detail).toContain('1 distinct night · 0 excluded');
 expect(overlap.parts.commercial[1].detail).not.toContain('Based on');
 expect(overlap.parts.commercial[1].links[0].href).toContain('activityPeriod=weekEnding&activityDate=2026-12-28');
 const monthly=await (await read('range=month&date=2026-12-22')).json();
 expect(monthly.parts.commercial[1].links[0].href).toContain('activityPeriod=month&activityDate=2026-12-22');
 const sunday=await (await read('range=week&date=2026-12-27')).json();
 expect(sunday.parts.commercial[1].links[0].href).toContain('activityPeriod=week&activityDate=2026-12-22');
 expect(overlap.parts.commercial[1].evidence.filter((line:string)=>line.includes('· Shared night'))).toHaveLength(2);
 expect(overlap.parts.commercial[0].value).toBe('MX$90 · 1/7 nights');
 db.many.mockResolvedValue(new Map([[programmingScope(date),{state:{[briefingKey]:{b:{decision:{value:'NO GO'}}}}}]]));
 const one=await (await read()).json();
 expect(one.parts.commercial[1].value).toBe('Karaoke · MX$90');
 db.archive.mockRejectedValue(Error('secret'));
 const partial=await (await read()).json();
 expect(partial.parts.commercial[0].value).toBe('Unavailable');
 expect(partial.parts.improvements[0].value).toContain('1/2');
 expect(JSON.stringify(partial)).not.toContain('secret');
});

it('ranks the selected week by mean full-night sales and counts only covered nights in the divisor',async()=>{
 db.profile.mockResolvedValue({...profile,permissions:[...profile.permissions,'REPORT_FINANCE_VIEW','REPORT_OPERATIONS_VIEW','REPORT_GUEST_VIEW']});
 const dates=['2026-12-22','2026-12-23','2026-12-24','2026-12-25'];
 const calendarEvents=[
  {...event,id:'first',date:dates[0]}, {...event,id:'second',date:dates[1]},
  {...event,id:'winner',date:dates[2],title:'Trivia'}, {...event,id:'missing',date:dates[3],title:'Trivia'},
  {...event,id:'outside',date:'2026-12-14',title:'Previous week'}
 ];
 db.read.mockResolvedValue({scope:'tools',state:{...state,calendarEvents}});
 const archive=new Map(dates.map((date,i)=>{
  const net=[600,700,1000,9000][i];
  const order={uuid:date,total:net,storeUuid:'fff7b098-dea1-435b-9e98-0fbe4ca677df',createdAt:date+'T18:00:00-06:00',status:'FINISHED'};
  const item={itemStatus:'ACTIVE',orderUuid:date,currencyCode:'MXN',quantity:1,total:net};
  return [date,{date,revenue:net,orders:1,itemDetail:{orders:[order],items:[item]}}];
 }));
 db.archive.mockResolvedValue(archive);
 const report=await (await read()).json() as LearningReport;
 const [bar,ranking]=report.parts.commercial;
 expect(bar.value).toBe('MX$2,300 · 3/7 nights');
 expect(ranking.value).toBe('Trivia · MX$1,000');
 expect(ranking.detail).toContain('Lowest average · Karaoke · MX$650.');
 expect(ranking.detail).toContain('3 distinct nights · 1 excluded');
 expect(ranking.evidence).toContain('2026-12-25 · Trivia · Excluded · Missing Bar sales');
 expect(ranking.links?.map(l=>l.label)).not.toContain('Previous week · 2026-12-14');
 expect(db.archive).toHaveBeenCalledTimes(1);
});

it('keeps an empty monthly ranking linked to Month even after exactly seven completed days',async()=>{
 vi.setSystemTime(new Date('2026-12-08T18:00:00Z'));
 db.profile.mockResolvedValue({...profile,permissions:[...profile.permissions,'REPORT_FINANCE_VIEW','REPORT_OPERATIONS_VIEW','REPORT_GUEST_VIEW']});
 db.archive.mockResolvedValue(new Map());
 const report=await (await read('range=month&date=2026-12-01')).json();
 expect(report.parts.commercial[1].links[0].href).toContain('activityPeriod=month&activityDate=2026-12-07');
});
