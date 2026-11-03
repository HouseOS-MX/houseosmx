// Producer regression: scheduled refresh capability; saved-only reads are covered separately.
vi.mock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import {dobGuestKey} from '@/server/cloudbeds-dob';
import {resolveNationalityRow,resolveResidenceCountryRow} from '@/server/cloudbeds-nationalities';
import {getCanonicalCloudbedsNationalities,reconcileGuestCountriesRepresented} from '@/server/cloudbeds-sync';
import {buildNationalityReport} from '@/server/nationality-report';
import {dobGuest,dobSnapshot,dobToday} from './fixtures/dob-population';
const state=vi.hoisted(()=>({documents:new Map<string,any>(),feed:[] as any[],rosterComplete:false,seedCalls:[] as any[]}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>state.documents.get(scope)??null,
 saveSharedDocument:async(scope:string,value:any,revision:number)=>{const document={scope,state:structuredClone(value),revision:revision+1};state.documents.set(scope,document);return{ok:true,document}},
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(scope=>state.documents.has(scope)).map(scope=>[scope,state.documents.get(scope)])),
}));
vi.mock('@/server/preview-guest-fixtures',()=>({readPreviewGuestSource:async()=>null}));
vi.mock('@/server/cloudbeds-inhouse-guest-roster',()=>({getCloudbedsInHouseGuestRoster:async(seed:GuestSignal[])=>{state.seedCalls.push(seed);return{guests:state.feed,evidence:{},populationComplete:state.rosterComplete,departedGuestKeys:[]}}}));
const property='8335835769864192',scope=(domain:string)=>`canonical:${property}:${domain}`;
const currentScope=scope('guest-nationalities-current-v6');
const serviceDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const signal=(id:string)=>dobGuest(id,null,{checkIn:'2026-10-01',checkOut:'2026-10-03'});
const truth=(guest:GuestSignal,nationality='US',residence='FR')=>({guestReference:`guest:${guest.guestID}`,reservationReference:`reservation:${guest.reservationID}`,nationality:resolveNationalityRow(nationality?{guestNationality:nationality}:{}),residenceCountry:resolveResidenceCountryRow(residence?{guestCountry:residence}:{})});
function canonical(domain:string,data:any){state.documents.set(scope(domain),{revision:1,state:{schemaVersion:1,domain,source:'SYNTHETIC_TEST',propertyId:property,syncedAt:new Date().toISOString(),serviceDate:data.date,data,attempts:1}})}
function inputs(current:GuestSignal[],retained=current,extra=0,evidence=current.map(row=>truth(row)),profiles=current){
 const date=serviceDate(),stamp=new Date().toISOString();
 canonical('pms-today',dobToday(current,extra,stamp,date));
 canonical('guests-current-v5',{ok:true,date,guests:profiles,countryContextEvidence:evidence});
 state.documents.set(scope('guest-dob-current-v1'),{revision:1,state:dobSnapshot(retained,{serviceDate:date,stamp,complete:false})});
 state.feed=profiles;
}
function reconcile(read:Awaited<ReturnType<typeof getCanonicalCloudbedsNationalities>>,n:number){
 const context=read.data.guestCountriesRepresented,sum=context.countries.reduce((total,row)=>total+row.count,0);
 expect(sum).toBe(context.representedGuests);expect(sum+context.unknownGuests).toBe(n);expect(context.totalGuests).toBe(n);
 expect(context.fromExplicitNationality+context.fromResidenceFallback).toBe(sum);expect(context.uniqueCountries).toBe(context.countries.length);
 const report=buildNationalityReport(read);expect(report.countries.reduce((total,row)=>total+row.count,0)).toBe(sum);expect(report.summary).toMatchObject({totalGuests:n,representedGuests:sum,unresolvedGuests:n-sum});
 return context;
}
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-10-03T16:00:00Z');state.documents.clear();state.feed=[];state.seedCalls=[];state.rosterComplete=false;vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-test-only');vi.stubGlobal('fetch',vi.fn(async()=>{throw new Error('Unexpected country provider lookup')}))});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
describe('Current PMS membership before country assignment',()=>{
 it('replaces the observed 143-row/98-headline cache using only 98 current identities',async()=>{
  const current=Array.from({length:98},(_,index)=>signal(`current-${index}`)),historical=Array.from({length:45},(_,index)=>signal(`historical-${index}`));
  inputs(current,[...current,...historical]);canonical('guest-nationalities-current-v6',{ok:true,date:serviceDate(),guestCountriesRepresented:{countries:[{code:'US',name:'United States',count:143}],totalGuests:98,representedGuests:98,unknownGuests:0,uniqueCountries:1,fromExplicitNationality:98,fromResidenceFallback:0}});
  const read=await getCanonicalCloudbedsNationalities(),context=reconcile(read,98);
  expect(context.countries).toEqual([{code:'US',name:'United States',count:98}]);expect(read.data.diagnostics.candidates).toBe(98);expect(state.seedCalls[0]).toHaveLength(98);expect(fetch).not.toHaveBeenCalled();
  expect(state.documents.get(currentScope).state.data).toEqual(read.data);
 });
 it('counts duplicate guest and duplicate evidence rows once, using nationality ahead of residence',async()=>{
  const one=signal('one');inputs([one],[one,one],0,[truth(one,'DE','US'),truth(one,'DE','US')],[one,one]);
  expect(reconcile(await getCanonicalCloudbedsNationalities(),1)).toMatchObject({countries:[{code:'DE',count:1}],fromExplicitNationality:1,fromResidenceFallback:0});
 });
 it('uses residence only when nationality is unavailable and counts an unknown current guest once',async()=>{
  const rows=[signal('nationality'),signal('residence'),signal('unknown')];inputs(rows,rows,0,[truth(rows[0],'GB','US'),truth(rows[1],'','CA'),truth(rows[2],'','')]);
  expect(reconcile(await getCanonicalCloudbedsNationalities(),3)).toMatchObject({representedGuests:2,unknownGuests:1,fromExplicitNationality:1,fromResidenceFallback:1});
 });
 it('counts unenumerated current PMS slots once as unresolved without inventing identities',async()=>{
  const one=signal('one');inputs([one],[one],97);const read=await getCanonicalCloudbedsNationalities();
  expect(reconcile(read,98)).toMatchObject({representedGuests:1,unknownGuests:97});expect(read.data.diagnostics.candidates).toBe(1);
 });
 it('removes a checked-out guest from a still-fresh cache and retains no historical country row',async()=>{
  const rows=[signal('stayover'),signal('checkout')];inputs(rows);reconcile(await getCanonicalCloudbedsNationalities(),2);
  inputs([rows[0]],rows,0,rows.map(row=>truth(row)),[rows[0],{...rows[1],status:'checked_out'}]);
  expect(reconcile(await getCanonicalCloudbedsNationalities(),1).countries).toEqual([{code:'US',name:'United States',count:1}]);
 });
 it('refreshes membership even when a checkout and check-in leave the PMS count unchanged',async()=>{
  const departed=signal('departed'),arrival=signal('arrival');inputs([departed]);reconcile(await getCanonicalCloudbedsNationalities(),1);
  inputs([arrival],[departed,arrival],0,[truth(departed),truth(arrival,'DE','US')]);
  expect(reconcile(await getCanonicalCloudbedsNationalities(),1).countries).toEqual([{code:'DE',name:'Germany',count:1}]);
 });
 it('adds a real current check-in and the same guest cannot contribute a second residence assignment',async()=>{
  const prior=signal('prior'),arrival=signal('arrival');inputs([prior]);reconcile(await getCanonicalCloudbedsNationalities(),1);
  inputs([prior,arrival],[prior,arrival],0,[truth(prior),truth(arrival,'MX','FR')]);
  const context=reconcile(await getCanonicalCloudbedsNationalities(),2);expect(context.representedGuests).toBe(2);expect(context.countries.some(row=>row.code==='FR')).toBe(false);
 });
 it('preserves a current stayover country across the real CDMX midnight, including an overdue scheduled checkout',async()=>{
  const row=signal('stayover');vi.setSystemTime('2026-10-03T05:59:59Z');inputs([row]);const before=reconcile(await getCanonicalCloudbedsNationalities(),1);
  vi.setSystemTime('2026-10-03T06:00:01Z');canonical('pms-today',dobToday([row],0,new Date().toISOString(),serviceDate()));canonical('guests-current-v5',{ok:true,date:serviceDate(),guests:[],countryContextEvidence:[truth(row)]});state.feed=[];
  const after=reconcile(await getCanonicalCloudbedsNationalities(),1);expect(after).toEqual(before);expect(fetch).not.toHaveBeenCalled();
 });
 it('does not arbitrarily select retained guests from an overfull current reservation',async()=>{
  const one=signal('one'),two={...signal('two'),reservationID:one.reservationID};inputs([one],[one,two],0,[truth(one),truth(two)],[one,two]);
  expect(reconcile(await getCanonicalCloudbedsNationalities(),1)).toMatchObject({representedGuests:0,unknownGuests:1,countries:[]});
 });
 it('rejects headline-only clamping even when the headline already equals the PMS population',()=>{
  expect(()=>reconcileGuestCountriesRepresented({countries:[{code:'US',name:'United States',count:143}],representedGuests:98,unknownGuests:0,totalGuests:98,uniqueCountries:1,fromExplicitNationality:98,fromResidenceFallback:0},98)).toThrow('Country rows do not reconcile');
 });
 it('does not publish a country report against an estimated or inconsistent current PMS population',async()=>{
  const row=signal('one');inputs([row]);state.documents.get(scope('pms-today')).state.data.inHouse[0].guestCountEstimated=true;
  await expect(getCanonicalCloudbedsNationalities()).rejects.toThrow('Authoritative current PMS');
 });
 it('returns the same persisted current projection on a subsequent report read',async()=>{
  const row=signal('one');inputs([row]);const first=await getCanonicalCloudbedsNationalities(),second=await getCanonicalCloudbedsNationalities();expect(second.data).toEqual(first.data);expect(state.seedCalls).toHaveLength(1);reconcile(second,1);
 });
});
