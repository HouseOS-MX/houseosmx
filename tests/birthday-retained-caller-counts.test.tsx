import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {emptyOverviewSource} from '@/domain/overview-source-result';
import {seedRuntime} from '@/simulator/seed';
import type {BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import type {StaffOverview} from '@/domain/staff-overview';

const m=vi.hoisted(()=>({date:'2026-11-06',data:null as StaffOverview|null,snapshot:null as BirthdaySnapshot|null,failed:false}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner',role:'Owner',active:true},profile:{id:'synthetic-owner',permissions:'ALL',properties:['8335835769864192']},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{...seedRuntime,operatingDate:m.date},addAudit:vi.fn()})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{scheduleStatus:'DRAFT',scheduleAssignments:[],people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[]}})}));
vi.mock('@/lib/use-overview-source',async importOriginal=>({...await importOriginal<typeof import('@/lib/use-overview-source')>(),OVERVIEW_OPERATIONAL_REFRESH_MS:60000,useOverviewSource:({key}:{key:string})=>({...emptyOverviewSource(),state:'CURRENT',value:key.startsWith('overview-operational')?m.data:null,latestAttempt:'SUCCESS'})}));
vi.mock('@/lib/use-front-desk-birthdays',()=>({useBirthdayCalendarDate:()=>m.date}));
vi.mock('@/components/FrontDeskBirthdaySource',()=>({useFrontDeskBirthdaySource:()=>({phase:m.failed?'LAST_CONFIRMED':'EXPIRED',value:null,lastConfirmed:m.snapshot,confirmedAt:m.snapshot?.dobSync?.lastConfirmedAt,refreshFailed:m.failed,message:'Synthetic retained evidence',coverage:{phase:'UNAVAILABLE',value:null,message:'Synthetic DOB coverage unavailable'}})}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED'},setWork:vi.fn()})}));
vi.mock('@/lib/use-programming-checks',()=>({useProgrammingChecks:()=>({state:{},status:'SYNCED'})}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskExceptionControls311',()=>({default:()=>null}));
vi.mock('@/components/NoShowSourceContext',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskGuestExperience',()=>({FrontDeskGuestExperience:({children}:{children:React.ReactNode})=><>{children}</>}));
vi.mock('next/dynamic',()=>({default:()=>()=>null}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...props}>{children}</a>}));
import {OverviewOperationalSurface,useOperationalOverview} from '@/components/OverviewOperationalSurface';
import FrontDeskCommand311 from '@/components/FrontDeskCommand311';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {TodayBirthdayProgramming} from '@/components/TodayBirthdayProgramming';

const stamp='2026-11-06T18:00:00.000Z';
const guests=Array.from({length:3},(_,i)=>({reservationID:'SYN-R-'+i,guestID:'SYN-G-'+i,guestName:'Synthetic birthday '+i,birthDate:'2000-11-06',birthdayDate:'2026-11-06',birthdayInDays:0,birthdayToday:true,checkIn:'2026-11-04',checkOut:'2026-11-10',status:'checked_in'}));
let view:ReactTestRenderer|undefined;
const text=(n:any):string=>typeof n==='string'?n:(n?.children??[]).map(text).join('');
function Overview({surface}:{surface:'house'|'staff'}){const {source,weather}=useOperationalOverview(surface);return <OverviewOperationalSurface surface={surface} data={source.value??undefined} source={source} weather={weather}/>}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(stamp);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval,addEventListener:vi.fn(),removeEventListener:vi.fn()});vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:false},{status:503})));m.failed=false;});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals()});

for(const phase of ['EXPIRED','LAST_CONFIRMED'] as const)for(const surface of ['house','staff','frontdesk'] as const)it(`${surface} actual caller keeps ${phase} current count unknown, previous count labelled, and names visible`,async()=>{
 m.failed=phase==='LAST_CONFIRMED';vi.setSystemTime(Date.parse(stamp)+(m.failed?300000:600001));
 const data=overviewOperationalFixture({date:m.date,asOf:stamp});data.calendarDate=m.date;
 for(const key of ['condition','coverage','countries','map','rooftop','today','yesterday','experience','priorities'] as const){const section=data[key];if(section)Object.assign(section,{state:'RESTRICTED',data:null});}
 Object.assign(data.context.data!,{birthdayDate:m.date,birthdays:3,birthdayNames:guests.map(g=>g.guestName),birthdayLastConfirmed:{date:m.date,asOf:stamp,today:3,tomorrow:0,later:0,upcoming:3},birthdayEvidence:{state:m.failed?'LAST_CONFIRMED':'CURRENT',asOf:stamp,detail:'Synthetic birthday evidence'}});m.data=data;
 m.snapshot={ok:true,date:m.date,birthdays:guests as never,upcomingBirthdays:guests as never,birthdayHorizonDays:7,dobSync:{status:'COMPLETE',lastConfirmedAt:stamp,quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}},guestDataCoverage:{birthdayAlertsComplete:true,populationComplete:true}};
 await act(async()=>{view=create(surface==='frontdesk'?<FrontDeskCommand311/>:<Overview surface={surface}/>)});
 const context=view!.root.findByType(TodayContextPanel),programming=view!.root.findByType(TodayBirthdayProgramming);
 expect(programming.props.count).toBeNull();expect(programming.props.lastConfirmedCount).toBe(3);
 for(const component of [context,programming]){const rendered=text(component);expect(rendered).toContain('In-house birthdays today: unknown');expect(rendered).toContain('Last confirmed in-house birthdays today: 3');expect(rendered.replace('Last confirmed in-house birthdays today: 3','')).not.toContain('In-house birthdays today: 3');for(const guest of guests)expect(rendered).toContain(guest.guestName);expect(rendered).toContain(phase==='EXPIRED'&&surface==='frontdesk'?'EXPIRED':'LAST');}
 const original=JSON.stringify(view!.toJSON());await act(async()=>view!.update(surface==='frontdesk'?<FrontDeskCommand311/>:<Overview surface={surface}/>));expect(JSON.stringify(view!.toJSON())).toBe(original);
});
