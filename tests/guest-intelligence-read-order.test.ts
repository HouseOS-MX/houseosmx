import {beforeEach,describe,expect,it,vi} from 'vitest';

const m=vi.hoisted(()=>Object.fromEntries(['session','permission','guests','nationality','today','travel','snapshot','coverage','control','dobThreeS','nationalityThreeS','activation','planning','retained'].map(key=>[key,vi.fn()])) as Record<string,ReturnType<typeof vi.fn>>);
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:m.session}));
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

const deferred=<T,>()=>{let resolve!:(value:T)=>void,reject!:(reason:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}};
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
const open=(query='')=>GET(new Request('https://isolated.invalid/api/integrations/cloudbeds/guest-intelligence'+query));
beforeEach(()=>{
 vi.clearAllMocks();
 m.session.mockResolvedValue({id:'isolated-reader'});m.permission.mockResolvedValue(true);
 m.guests.mockResolvedValue({data:{ok:true,date:'2026-11-09',source:'CLOUDBEDS_PMS',guests:[],nationalities:{totalGuests:8},countryContextGaps:'PRIVATE',countryContextEvidence:'PRIVATE'},sync:{syncedAt:'2026-11-09T18:00:00Z'}});
 m.nationality.mockResolvedValue({data:{nationalities:{totalGuests:8}},sync:{syncedAt:'2026-11-09T17:59:00Z'}});
 m.today.mockResolvedValue({data:{date:'2026-11-09',counts:{inHouseGuests:8}}});m.travel.mockResolvedValue({parties:[]});
 m.snapshot.mockResolvedValue({birthdays:{guests:[],diagnostics:{}},roster:{guests:[],diagnostics:{}}});
 m.coverage.mockResolvedValue({guests:[],coverage:{expectedGuests:8,sourceObservedPopulation:7,profileMissing:1}});
 for(const key of ['control','dobThreeS','nationalityThreeS','activation'])m[key].mockResolvedValue(null);
 m.planning.mockResolvedValue({});m.retained.mockResolvedValue({ok:true,retained:true,date:'2026-11-09'});
});

describe('Guest Intelligence independent read ordering',()=>{
 it('does not hold DOB reads and existing governance behind optional travel attribution',async()=>{
  const slow=deferred<unknown>();m.travel.mockReturnValue(slow.promise);const request=open();await flush();
  expect(m.snapshot).toHaveBeenCalledTimes(1);expect(m.coverage).toHaveBeenCalledTimes(1);expect(m.activation).toHaveBeenCalledTimes(1);
  slow.resolve({parties:['isolated-party']});const response=await request;expect(response.status).toBe(200);expect((await response.json()).travelParty).toEqual({parties:['isolated-party']});
 });
 it('starts optional party planning before governance completes but preserves governance write order',async()=>{
  const blocked=deferred<unknown>();m.control.mockReturnValue(blocked.promise);const request=open();await flush();
  expect(m.planning).toHaveBeenCalledTimes(1);expect(m.dobThreeS).not.toHaveBeenCalled();expect(m.nationalityThreeS).not.toHaveBeenCalled();expect(m.activation).not.toHaveBeenCalled();
  blocked.resolve(null);await request;
  expect(m.dobThreeS.mock.invocationCallOrder[0]).toBeGreaterThan(m.control.mock.invocationCallOrder[0]);
  expect(m.activation.mock.invocationCallOrder[0]).toBeGreaterThan(m.dobThreeS.mock.invocationCallOrder[0]);
  expect(m.activation.mock.invocationCallOrder[0]).toBeGreaterThan(m.nationalityThreeS.mock.invocationCallOrder[0]);
 });
 it('still reads membership coverage after the potentially refreshing DOB snapshot completes',async()=>{
  const blocked=deferred<unknown>();m.snapshot.mockReturnValue(blocked.promise);const request=open();await flush();expect(m.coverage).not.toHaveBeenCalled();
  blocked.resolve({birthdays:{guests:[]},roster:{guests:[]}});await request;expect(m.coverage).toHaveBeenCalledWith('2026-11-09');
 });
 it('preserves optional attribution failures as null/empty context, not a lost canonical response',async()=>{
  m.travel.mockRejectedValue(new Error('isolated travel failure'));m.planning.mockRejectedValue(new Error('isolated planning failure'));
  const response=await open(),body=await response.json();expect(response.status).toBe(200);expect(body.travelParty).toBeNull();expect(body.birthdayPlanning).toEqual({});expect(body.dobSync.lastConfirmedAt).toBe('2026-11-09T18:00:00Z');expect(body.nationalityConfirmedAt).toBe('2026-11-09T17:59:00Z');expect(JSON.stringify(body)).not.toContain('PRIVATE');
 });
 it('does not turn mandatory coverage failure into an empty or complete result',async()=>{m.coverage.mockRejectedValue(new Error('isolated source failure'));const response=await open();expect(response.status).toBe(503);expect((await response.json()).ok).toBe(false);expect(m.control).not.toHaveBeenCalled()});
 it.each([401,403])('denies %s before source reads',async status=>{if(status===401)m.session.mockResolvedValue(null);else m.permission.mockResolvedValue(false);expect((await open()).status).toBe(status);expect(m.guests).not.toHaveBeenCalled();expect(m.travel).not.toHaveBeenCalled();expect(m.snapshot).not.toHaveBeenCalled()});
 it('leaves the retained saved-only path free of provider and governance work',async()=>{expect((await open('?view=retained')).status).toBe(200);expect(m.retained).toHaveBeenCalledTimes(1);for(const key of ['guests','today','travel','snapshot','coverage','control','activation','planning'])expect(m[key]).not.toHaveBeenCalled()});
});
