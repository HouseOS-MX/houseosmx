import {beforeEach,describe,expect,it,vi} from 'vitest';
import {dobGuest,dobSnapshot,dobToday,date,at} from './fixtures/dob-population';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';

const state=vi.hoisted(()=>({documents:new Map<string,any>(),today:null as any,guests:null as any}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>state.documents.get(scope)??null,saveSharedDocument:async(scope:string,value:unknown,revision:number)=>{const document={state:value,revision:revision+1};state.documents.set(scope,document);return{ok:true,document};}}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>({data:state.today,sync:{freshness:'LIVE',syncedAt:at}}),getCanonicalCloudbedsGuests:async()=>({data:state.guests,sync:{freshness:'LIVE',syncedAt:at}})}));
import {seedDailyBriefSnapshot,refreshDailyBriefSnapshotFromFreshSources} from '@/server/daily-house-brief-snapshot';

beforeEach(()=>{
 state.documents.clear();
 const rows=[dobGuest('known'),dobGuest('missing',null)],today=dobToday(rows,2);
 today.inHouse=today.inHouse.map(row=>({...row,assignedRooms:[]}));state.today=today;
 state.guests={ok:true,date,guests:rows,upcomingBirthdays:[],birthdayHorizonDays:7,birthdayHorizonEnd:'2026-10-09',nationalities:{countries:[],representedGuests:4,unknownGuests:0,totalGuests:4}};
 const snapshot=dobSnapshot(rows,{complete:false,evidence:{'g:missing':'DOB_ABSENT_CONFIRMED'}});
 state.documents.set(`canonical:8335835769864192:guest-dob-birthdays-${date}-v1`,{state:snapshot,revision:1});
 state.documents.set('canonical:8335835769864192:pms-today',{state:{schemaVersion:1,data:today,syncedAt:at},revision:1});
 state.documents.set('canonical:8335835769864192:guests-current-v5',{state:{schemaVersion:1,data:state.guests,syncedAt:at},revision:1});
});

describe('Daily Brief inherits reconciled DOB truth',()=>{
 it.each(['seed','fresh'])('uses the same current projection for %s publication without inventing missing DOBs',async mode=>{
  const snapshot=state.documents.get(`canonical:8335835769864192:guest-dob-birthdays-${date}-v1`).state;
  const expected=projectCurrentDobCoverage(state.today,snapshot,state.guests.guests,at).coverage;
  const brief=mode==='seed'?await seedDailyBriefSnapshot(date):await refreshDailyBriefSnapshotFromFreshSources(date);
  expect(brief?.data.guests?.guestDataCoverage).toMatchObject({expectedGuests:4,dobKnown:1,dobUnknown:null,dobCoverageStatus:'PARTIAL',dobIdentifiedMissing:1,dobUnresolved:2,dobCoverage:expected});
  expect(snapshot.roster.guests).toHaveLength(2);
 });
});
