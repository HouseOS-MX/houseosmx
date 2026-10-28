import {beforeEach,describe,expect,it,vi} from 'vitest';
const mock=vi.hoisted(()=>({user:{id:'synthetic-owner',displayName:'Synthetic Owner',role:'Owner'} as {id:string;displayName:string;role:string}|null,assignment:null as null|{permissions:'ROLE_DEFAULT'|'ALL'|string[];properties:string[]},canonical:vi.fn(),projection:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>mock.user}));
vi.mock('@/server/access-assignments',()=>({getUserAccessAssignment:async()=>mock.assignment}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsGuests:()=>mock.canonical(),getCanonicalCloudbedsNationalities:async()=>({data:{nationalities:{countries:[],representedGuests:0,unknownGuests:10,totalGuests:10}}}),getCanonicalCloudbedsToday:async()=>({data:{counts:{inHouseGuests:10}}})}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({getCloudbedsDobSnapshot:async()=>({})}));
vi.mock('@/server/cloudbeds-dob-coverage',()=>({readCurrentDobCoverage:()=>mock.projection()}));
vi.mock('@/server/dob-three-s',()=>({syncDobThreeSIfActivated:async()=>null}));
vi.mock('@/server/cloudbeds-checkin-audit',()=>({getCloudbedsCheckInActors:async()=>({}),ensureCloudbedsCheckInTracking:async()=>({status:'UNAVAILABLE',detail:'Synthetic fixture only'})}));
import {GET} from '@/app/api/integrations/cloudbeds/dob-missing/route';
import {reconcileCurrentDobCoverage} from '@/server/cloudbeds-dob-population';

beforeEach(()=>{mock.user={id:'synthetic-owner',displayName:'Synthetic Owner',role:'Owner'};mock.assignment=null;mock.canonical.mockReset();mock.projection.mockReset();const stamp=new Date().toISOString();const guests=Array.from({length:8},(_,i)=>({guestID:'SYN-G-'+i,reservationID:'SYN-STAY',guestName:'Synthetic Guest '+i,status:'checked_in',birthDate:i<6?'2000-01-01':null,checkIn:'2026-10-27',checkOut:'2026-10-30'}));const projection=reconcileCurrentDobCoverage({population:{date:'2026-10-28',asOf:stamp,authoritative:true,expectedGuests:10,stays:[{reservationID:'SYN-STAY',guestCount:10}]},guests:guests as never,source:{status:'PARTIAL',populationComplete:false,observedPopulation:8,lastAttemptAt:stamp}});mock.projection.mockResolvedValue(projection);mock.canonical.mockResolvedValue({data:{date:'2026-10-28',birthdayHorizonEnd:'2026-11-04',guests,nationalities:{countries:[],representedGuests:0,unknownGuests:10,totalGuests:10}}});});
describe('unchanged DOB detail endpoint resolved access and source contract',()=>{
 it.each(['Owner','Reception'])('permits existing authorized %s access with canonical count/detail parity',async role=>{mock.user!.role=role;const response=await GET();expect(response.status).toBe(200);const body=await response.json();expect(body.coverage).toMatchObject({expectedGuests:10,dobKnown:6,dobUnknown:4,dobIdentifiedMissing:2,dobUnresolved:2});expect(body.missingGuests).toHaveLength(2);expect(body.missingGuests[0].checkInAudit.attribution).toBe('HISTORY_NOT_CAPTURED');});
 it.each(['Bar','Cleaner','Volunteer'])('denies ordinary %s before retrieving guest evidence',async role=>{mock.user!.role=role;const response=await GET();expect(response.status).toBe(403);expect(mock.canonical).not.toHaveBeenCalled();expect(JSON.stringify(await response.json())).not.toContain('Synthetic Guest');});
 it('denies an unauthenticated request before any source retrieval',async()=>{mock.user=null;expect((await GET()).status).toBe(401);expect(mock.canonical).not.toHaveBeenCalled();});
 it('honors a wrong-property resolved grant even for Owner',async()=>{mock.assignment={permissions:'ALL',properties:['OTHER']};expect((await GET()).status).toBe(403);expect(mock.canonical).not.toHaveBeenCalled();});
 it('honors an explicit denied permission even for Owner',async()=>{mock.assignment={permissions:[],properties:['8335835769864192']};expect((await GET()).status).toBe(403);expect(mock.canonical).not.toHaveBeenCalled();});
});
