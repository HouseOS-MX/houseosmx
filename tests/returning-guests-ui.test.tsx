import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import type {CloudbedsGuestIntelligence,GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import {arrivalView} from './helpers/returning-arrivals-fixture';
import {summarizeReturningGuests} from '@/domain/returning-guests';
const state=vi.hoisted(()=>({source:null as CloudbedsGuestIntelligence|null}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner'},profile:{permissions:'ALL',properties:'ALL'},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{guestCases:[]},addAudit:vi.fn()})}));
vi.mock('@/lib/use-guest-intelligence',()=>({useGuestIntelligence:()=>({details:state.source,summary:null,birthday:{phase:'UNKNOWN'},refreshing:false,error:null,summaryError:null,retry:vi.fn()})}));
let roots:ReactTestRenderer[]=[];
const guest=(id:string|null,returning:boolean|null):GuestSignal=>({reservationID:`r-${id}`,guestID:id,guestName:'Synthetic Guest',status:'checked_in',checkIn:'2026-10-30',checkOut:'2026-11-03',returning,stayCount:returning?2:returning===false?1:null,lastStayDate:returning?'2026-08-01':null,birthDate:null,birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,nationalityCode:null,nationalityName:null});
const source=(guests:GuestSignal[],status:CloudbedsGuestIntelligence['returningGuestsStatus'])=>({ok:true,guests,returningGuestsBasis:'COMPLETED_PRIOR_GUEST_ID_STAYS',returningGuestsStatus:status,returningGuests:0,date:'2026-10-30',source:'CLOUDBEDS_PMS',asOf:'2026-10-30T23:11:25Z',historyEnriched:1}) as CloudbedsGuestIntelligence;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime('2026-10-30T23:11:25Z');vi.stubGlobal('window',globalThis);(globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;});
afterEach(()=>{for(const root of roots)act(()=>root.unmount());roots=[];vi.useRealTimers();vi.unstubAllGlobals();});
async function views(value:CloudbedsGuestIntelligence){state.source=value;vi.stubGlobal('fetch',vi.fn(async()=>Response.json(arrivalView(value.guests.map(g=>({...g,status:'confirmed'})),value.date,value.asOf))));const Page=(await import('@/app/operations/guest-intelligence/page')).default,FrontDesk=(await import('@/components/FrontDeskReturningGuests')).default;await act(async()=>{roots.push(create(<Page/>),create(<FrontDesk/>));});return roots.map(root=>JSON.stringify(root.toJSON()));}
describe('One returning-history summary across authorized views',()=>{
 it.each(['PARTIAL','UNAVAILABLE'] as const)('renders missing evidence as Unknown for %s instead of cached zero',async status=>{const texts=await views(source([guest('known',false),guest('unresolved',null)],status));for(const text of texts){expect(text).toMatch(/UNKNOWN|Unknown/i);expect(text).toContain('does not confirm a complete zero');expect(text).toContain('Repeat Guest Flag is not supplied');}});
 it('shows one confirmed match across duplicate guest-ID records in both views',async()=>{const value=source([guest('a',true),{...guest('a',true),reservationID:'second-record'},guest('b',null)],'PARTIAL');const texts=await views(value);expect(summarizeReturningGuests(value).count).toBe(1);expect(texts[0]).toContain('1+');expect(texts[1]).toContain('1+ CONFIRMED');for(const text of texts)expect(text).toContain('additional returning guests may be unconfirmed');});
 it('allows first-stay zero only when the whole source population is known',async()=>{const texts=await views(source([guest('a',false)],'LIVE'));for(const text of texts)expect(text).toContain('complete matching guest-ID histories');expect(summarizeReturningGuests(state.source!).count).toBe(0);});
 it('never uses an unidentified row or a name match to confirm returning status',()=>{expect(summarizeReturningGuests(source([guest(null,true),guest('a',null)],'LIVE'))).toMatchObject({count:null,unknown:2,guests:[]});});
 it('does not certify old retained false-zero snapshots under the repaired definition',()=>{const old=source([guest('a',false)],'LIVE');delete old.returningGuestsBasis;expect(summarizeReturningGuests(old)).toMatchObject({count:null,status:'UNAVAILABLE'});});
 it('keeps an authorized refresh/readback reproducible with the same source evidence',async()=>{const value=source([guest('a',true),guest('b',null)],'PARTIAL');const first=await views(value);for(const root of roots)act(()=>root.unmount());roots=[];const next=await views(JSON.parse(JSON.stringify(value)));expect(next).toEqual(first);});
 it('keeps last-confirmed positives prominent with original evidence time and unknowns separate in both views',async()=>{
  const confirmedAt='2026-10-30T21:00:00Z';
  const value=source([{...guest('a',true),returningHistory:{checkedAt:'2026-10-30T23:11:25Z',confirmedAt,retained:true}},guest('b',null)],'PARTIAL');value.historyEnriched=0;
  const texts=await views(value);
  for(const text of texts){expect(text).toContain('Last confirmed prior-stay evidence');expect(text).toContain(confirmedAt);expect(text).toContain('history not current');expect(text).toContain('1 guest remains unknown');}
  expect(texts[0]).toContain('RETURNING');expect(texts[1]).toContain('Welcome back ·');expect(texts[1]).toContain('1+ CONFIRMED');expect(texts[1]).toContain('Individual prior-stay confirmations retain their original clocks.');expect(summarizeReturningGuests(value)).toMatchObject({count:1,unknown:1,status:'PARTIAL'});
 });
});
