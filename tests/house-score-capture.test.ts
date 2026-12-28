import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {SharedDocument} from '@/server/house-store';
import {captureHouseScore} from '@/server/house-score-capture';
import {scoreScope,closedScores,readScoreRecord} from '@/server/house-score-record';

const db=vi.hoisted(()=>({docs:new Map<string,SharedDocument>(),net:30000 as number|null,conflict:false}));
vi.mock('@/server/house-store',()=>{
 const one=async(s:string)=>db.docs.get(s)??null;
 const many=async(scopes:string[])=>new Map([...db.docs].filter(([s])=>scopes.includes(s)));
 return {getSharedDocumentRaw:one,getSharedDocumentsRaw:many,readSharedDocumentFieldsMany:many,readSharedDocumentFields:one,
  saveSharedDocument:async(scope:string,state:unknown,revision:number,updatedBy:string)=>{
    if(db.conflict||(db.docs.get(scope)?.revision??0)!==revision)return {ok:false};
    const document={scope,state,revision:revision+1,updatedBy,updatedAt:new Date().toISOString()};
    db.docs.set(scope,document);
    return {ok:true,document};
  }};
});
vi.mock('@/server/house-scorecard',()=>({sales:async(dates:string[])=>dates.map(date=>({date,net:db.net}))}));
vi.mock('@/server/daily-dob',()=>({readDailyDob:async()=>[]}));
vi.mock('@/server/overview-occupancy',()=>({readOverviewOccupancy:async(now:Date)=>({days:[{date:'2026-12-28',percent:90}],asOf:now.toISOString()})}));
vi.mock('@/server/parrot-live-population',()=>({readParrotLivePopulation:async()=>null}));
vi.mock('@/server/binding-store',()=>({readBedInspectionEvents:async()=>[]}));
vi.mock('@/domain/guest-moments',()=>({normalizeGuestMomentState:(v:unknown)=>v,projectGuestMomentPrivacy:(v:unknown)=>v}));
const date='2026-12-28',scope=scoreScope(date);
const before=new Date('2026-12-29T12:56:00Z'),after=new Date('2026-12-29T13:01:00Z');
const rights={manager:true,inspections:true,moments:true};
const read=()=>readScoreRecord(db.docs.get(scope),date)?.score;
function seed(scope:string,state:unknown){
 db.docs.set(scope,{scope,state,updatedAt:before.toISOString(),revision:1,updatedBy:'test'});
}
beforeEach(()=>{
 db.docs.clear();db.net=30000;db.conflict=false;
 seed('tools',{calendarEvents:[{id:'one',date,start:'19:00',end:'21:00',title:'Karaoke',type:'EVENT',status:'PUBLISHED'}],
  eventPlans:[{eventId:'one',departmentWork:[]}],maintenanceTickets:[]});
 seed('house',{guestCases:[],operatingDate:date,eventPreflight:{},exceptions:[]});
 const b={kind:'BIRTHDAY',birthdayDate:date};
 seed('guest-moments',{one:{...b,status:'COMPLETED',completion:{disposition:'COMPLETED'}},two:{...b,status:'PENDING'}});
});
describe('scheduled House score',()=>{
 it('freezes only the operating day that ended at 07:00, retaining its losses and no guest data',async()=>{
  await captureHouseScore(before);
  expect(read()?.status).toBe('LIVE');
  expect(read()?.items.find(i=>i.key==='occupancy')?.credit).toBe(1);
  expect(read()?.items.find(i=>i.key==='preflight')?.credit).toBe(0);
  expect(await closedScores([date],before,rights)).toEqual([]);
  expect((await captureHouseScore(after)).previous).toBe('CLOSED');
  const saved=read()!;
  expect(saved.items.find(i=>i.key==='birthday')?.credit).toBe(.5);
  expect(saved.items.find(i=>i.key==='sales')?.credit).toBe(1);
  expect(saved.status).toBe('CLOSED');
  expect(await closedScores([date],after,rights)).toEqual([saved]);
  const limited=await closedScores([date],after,{manager:false,inspections:false,moments:false});
  expect(limited[0].items.some(i=>i.key==='birthday'||i.area==='Operations')).toBe(false);
  db.net=0;
  await captureHouseScore(new Date('2026-12-29T13:06:00Z'));
  expect(read()).toEqual(saved);
  expect(db.docs.get(scope)?.revision).toBe(2);
 });
 it('cannot overwrite a newer observation or a different producer',async()=>{
  await captureHouseScore(before);
  expect((await captureHouseScore(before)).current).toBe('UNCHANGED');
  db.conflict=true;
  await expect(captureHouseScore(new Date(+before+1000))).rejects.toThrow('revision changed');
  const row=db.docs.get(scope)!;
  db.docs.set(scope,{...row,updatedBy:'other'});
  await expect(captureHouseScore(new Date(+before+2000))).rejects.toThrow('Invalid score receipt');
 });
 it('waits for settlement and never treats absent sales as zero',async()=>{
  db.net=null;
  await captureHouseScore(before);
  expect((await captureHouseScore(after)).previous).toBe('AWAITING_SALES');
  expect((await captureHouseScore(new Date(+after+30*60_000))).previous).toBe('CLOSED');
  expect(read()?.items.find(i=>i.key==='sales')?.credit).toBe('UNCONFIRMED');
 });
 it('does not backfill a missing day or finalize a stale snapshot',async()=>{
  await captureHouseScore(new Date(+before-15*60_000));
  expect((await captureHouseScore(after)).previous).toBe('UNAVAILABLE');
  expect(await closedScores(['2026-12-27',date],after,rights)).toEqual([]);
 });
});
