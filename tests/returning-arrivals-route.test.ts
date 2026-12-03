import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const m=vi.hoisted(()=>Object.fromEntries(['session','permission','guests','nationality','today','travel','snapshot','coverage','control','dobThreeS','nationalityThreeS','activation','planning','retained','receipt','fields','many'].map(key=>[key,vi.fn()])) as Record<string,ReturnType<typeof vi.fn>>);
vi.mock('@/server/scheduled-operational-status',()=>({readScheduledOperationalReceipt:m.receipt}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:m.session,readSharedDocumentFields:m.fields,readSharedDocumentFieldsMany:m.many}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:m.permission,permissionDenied:()=>Response.json({ok:false},{status:403})}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsGuests:m.guests,getCanonicalCloudbedsNationalities:m.nationality,getCanonicalCloudbedsToday:m.today}));
vi.mock('@/server/cloudbeds-travel-party',()=>({getCloudbedsTravelPartySummary:m.travel,getBirthdayPartyContexts:m.planning}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({DOB_REFRESH_MS:600000,getCloudbedsDobSnapshot:m.snapshot}));
vi.mock('@/server/cloudbeds-dob-coverage',()=>({readCurrentDobCoverage:m.coverage}));
vi.mock('@/server/guest-data-completeness-control',()=>({calculateGuestDataCoverage:()=>({status:'PARTIAL'}),syncGuestDataCompletenessControl:m.control}));
vi.mock('@/server/dob-three-s',()=>({syncDobThreeSIfActivated:m.dobThreeS}));
vi.mock('@/server/nationality-three-s',()=>({syncNationalityThreeSIfActivated:m.nationalityThreeS}));
vi.mock('@/server/birthday-activation-three-s',()=>({syncBirthdayActivationIfActive:m.activation}));
vi.mock('@/server/overview-retained-guests',()=>({readOverviewRetainedGuests:m.retained,canonicalBirthdayProjection:()=>({birthdays:[],upcomingBirthdays:[],dobSync:{lastConfirmedAt:'2026-11-09T18:00:00Z'}})}));
vi.mock('@/server/preview-guest-fixtures',()=>({previewGuestFixturesAllowed:()=>false}));
vi.mock('@/server/cloudbeds-request',()=>({cloudbedsFailureResponse:()=>Response.json({ok:false,error:'Source unavailable'},{status:503})}));
import {GET} from '@/app/api/integrations/cloudbeds/guest-intelligence/route';
import {arrivalInput,arrivalAt,arrivalDay,arrivalProperty} from './helpers/returning-arrivals-fixture';
const open=(query='?view=returning-arrivals&date='+arrivalDay)=>GET(new Request('https://isolated.invalid/api/integrations/cloudbeds/guest-intelligence'+query));
const scopes=['pms-today','guests-current-v5'].map(d=>'canonical:'+arrivalProperty+':'+d);
let docs:Map<string,any>;
beforeEach(()=>{
 vi.clearAllMocks();vi.useFakeTimers();vi.setSystemTime(arrivalAt);m.session.mockResolvedValue({id:'reception'});m.permission.mockResolvedValue(true);m.fields.mockResolvedValue(null);
 const i=arrivalInput([{reservationID:'R1',guestID:'G1',guestName:'Example',returning:true,stayCount:2,lastStayDate:'2026-10-10'}]);
 docs=new Map([['pms-today',i.today],['guests-current-v5',i.guests]].map(([domain,data])=>{const state:any={schemaVersion:1,domain,source:'CLOUDBEDS_PMS',propertyId:arrivalProperty,serviceDate:arrivalDay,syncedAt:arrivalAt};for(const [k,v] of Object.entries(data as object))state['data.'+k]=v;const scope='canonical:'+arrivalProperty+':'+domain;return[scope,{scope,revision:7,state}]}));m.many.mockImplementation(async()=>docs);
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('serves all saved eligible arrivals immediately using only bounded selected fields, no provider or writes',async()=>{
 const result=await open(),body=await result.json();expect(result.status).toBe(200);expect(result.headers.get('cache-control')).toBe('no-store');expect(body.arriving.returning.map((g:any)=>g.guestID)).toEqual(['G1']);expect(body.baseline.status).toBe('UNAVAILABLE');
 expect(m.many.mock.calls[0][0]).toEqual(scopes);expect(m.many.mock.calls[0][1]).toHaveLength(16);expect(m.fields).toHaveBeenCalledWith('published-daily-house-brief:'+arrivalDay,['version','date','briefTime','generatedAt','data.guests.returningArrivalsBaseline']);
 for(const key of ['guests','nationality','today','travel','snapshot','coverage','control','dobThreeS','nationalityThreeS','activation','planning','retained','receipt'])expect(m[key]).not.toHaveBeenCalled();expect(JSON.stringify(body)).not.toMatch(/birthDate|balance|nationality/);
});
it.each(['signed out','no guests','wrong property access'])('rejects %s before reading saved guest data',async reason=>{
 if(reason==='signed out')m.session.mockResolvedValue(null);else m.permission.mockResolvedValue(false);const result=await open();expect(result.status).toBe(reason==='signed out'?401:403);expect(m.many).not.toHaveBeenCalled();expect(m.fields).not.toHaveBeenCalled();
});
it.each(['2026-12-02','2026-12-04','invalid',''])('rejects noncurrent or invalid date %s before source reads',async date=>{expect((await open('?view=returning-arrivals&date='+date)).status).toBe(400);expect(m.many).not.toHaveBeenCalled();});
it.each(['property','date','clock','revision','scope'])('fails closed on wrong %s membership proof',async key=>{
 const p=docs.get(scopes[0]);if(key==='property')p.state.propertyId='other';if(key==='date')p.state.serviceDate='2026-12-02';if(key==='clock')p.state.syncedAt='bad';if(key==='revision')p.revision=0;if(key==='scope')p.scope='other';expect((await open()).status).toBe(503);
});
it('keeps current membership with unavailable history explicitly pending, never zero',async()=>{docs.delete(scopes[1]);const b=await(await open()).json();expect(b.arriving).toMatchObject({confirmedReturning:null,missingProfiles:1,complete:false});expect(b.historySource).toBe('UNAVAILABLE');});

it.each(['missing publication marker','zero revision','wrong scope'])('never uses a %s as a published comparison baseline',async boundary=>{const {captureReturningArrivalsBaseline}=await import('@/domain/returning-arrivals'),i=arrivalInput([{reservationID:'OLD',guestID:'OLD-P',guestName:'Old Example',returning:null}]),b=captureReturningArrivalsBaseline(i);const document:any={scope:'published-daily-house-brief:'+arrivalDay,revision:1,state:{version:1,date:arrivalDay,briefTime:'07:00',generatedAt:arrivalAt,'data.guests.returningArrivalsBaseline':b}};if(boundary==='missing publication marker')delete document.state.briefTime;if(boundary==='zero revision')document.revision=0;if(boundary==='wrong scope')document.scope='daily-house-brief:'+arrivalDay;m.fields.mockResolvedValue(document);const body=await(await open()).json();expect(body.baseline.status).toBe('UNAVAILABLE');expect(body.arriving.returning[0].change).toBeNull();});
