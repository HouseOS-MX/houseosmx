import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const date='2026-11-03';
const guest=(id='g1',extra:Record<string,unknown>={})=>({guestID:id,guestName:'Synthetic '+id,birthDate:'1990-01-01',guestNationality:'MX',guestCountry:'MX',status:'checked_in',...extra});
const reservation=(id='r1',guests=[guest()],extra:Record<string,unknown>={})=>({reservationID:id,status:'checked_in',startDate:'2026-11-01',endDate:'2026-11-05',numberOfGuests:guests.length,guestList:guests,...extra});
const load=async()=>({...await import('@/server/cloudbeds-inhouse-guest-roster'),...await import('@/server/cloudbeds-nationalities'),...await import('@/server/cloudbeds-reservation-roster'),...await import('@/server/cloudbeds-request'),...await import('@/server/supporting-refresh-outcome')});
it('does not let inherited parent status override explicit detail checkout or not-checked-in membership',async()=>{
 const m=await load(),list=reservation('R',[guest('A',{status:undefined}),guest('B',{status:undefined,startDate:null,endDate:null})],{numberOfGuests:4});
 const detail=reservation('R',[guest('A',{status:undefined,guestStatus:'checked_out'}),guest('B',{status:undefined,guestStatus:'not_checked_in'})],{numberOfGuests:4});
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>Response.json({success:true,data:input.pathname.endsWith('/getReservations')?[list]:detail})));
 const prior=m.reservationGuestSignals(list);
 const r=await m.withCloudbedsRequestBudget(async()=>({raw:await m.getCloudbedsReservationRoster(),dob:await m.getCloudbedsInHouseGuestRoster(prior,date,4),country:await m.getCloudbedsInHouseNationalitySummary([],date)}));
 expect(r.raw.rows.map(g=>g.status)).toEqual(['checked_out','not_checked_in']);
 expect(r.dob.guests).toEqual([]);expect(r.dob.populationComplete).toBe(false);
 expect(r.dob.departedGuestKeys?.sort()).toEqual(['g:A','g:B']);expect(r.country.guests).toEqual([]);
 const {reconcileDobGuests}=await import('@/server/cloudbeds-dob-snapshot');
 const retained=reconcileDobGuests({prior,current:r.dob.guests,evidence:r.dob.evidence,populationComplete:false,departedGuestKeys:r.dob.departedGuestKeys,date,horizonEnd:'2026-11-09',mode:'ROSTER'});
 expect(retained).toEqual([]);expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([false,true])('preserves explicit individual status over inferred copies regardless of page order (%s)',async reverse=>{
 const m=await load(),copies=[reservation('R',[guest('A',{status:undefined})]),reservation('R',[guest('A',{status:'not_checked_in'})])];
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:reverse?copies.reverse():copies})));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,1);expect(r.guests).toEqual([]);expect(r.populationComplete).toBe(false);expect(r.departedGuestKeys).toEqual(['g:A']);
});
it('keeps an explicitly current second reservation despite not-checked-in evidence in another reservation',async()=>{
 const m=await load(),copies=[reservation('old',[guest('A',{status:'not_checked_in'})]),reservation('new',[guest('A')])];
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:copies})));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,1);expect(r.guests.map(g=>g.reservationID)).toEqual(['new']);expect(r.departedGuestKeys).toEqual([]);
});
beforeEach(()=>{vi.resetModules();vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-bulk');});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.useRealTimers();});
it('shares the complete checked-in reservation population between sequential DOB and nationality phases of one producer',async()=>{
 const m=await load(),calls:URL[]=[];vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{calls.push(input);if(input.pathname.endsWith('getGuestsByFilter'))return Response.json({success:false,message:'At least one of [reservationID, roomID, guestName] is required'});return Response.json({success:true,data:[reservation()]});}));
 const result=await m.withCloudbedsRequestBudget(async()=>({dob:await m.getCloudbedsInHouseGuestRoster([],date,1),country:await m.getCloudbedsInHouseNationalitySummary([],date)}));
 expect(result.dob.populationComplete).toBe(true);expect(result.country.nationalityTruth.KNOWN).toBe(1);expect(calls).toHaveLength(1);expect(calls[0].pathname).toContain('getReservations');expect(Object.fromEntries(calls[0].searchParams)).toEqual({propertyID:'8335835769864192',status:'checked_in',includeGuestsDetails:'true',includeAllRooms:'true',pageNumber:'1',pageSize:'100'});
});
it('coalesces simultaneous readers but does not reuse a completed population in a later interval',async()=>{
 const m=await load();let release!:()=>void;const pending=new Promise<void>(r=>release=r);const f=vi.fn(async()=>{await pending;return Response.json({success:true,data:[]})});vi.stubGlobal('fetch',f);
 const run=m.withCloudbedsRequestBudget(()=>Promise.all([m.getCloudbedsReservationRoster(),m.getCloudbedsReservationRoster()]));release();await run;expect(f).toHaveBeenCalledTimes(1);await m.withCloudbedsRequestBudget(()=>m.getCloudbedsReservationRoster());expect(f).toHaveBeenCalledTimes(2);
});
it('keeps inferred population rows while separately identifying explicit individual membership for birthday checks',async()=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:[reservation('R',[guest('inferred',{status:undefined}),guest('explicit')])]})));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,2);expect(r.guests.map(g=>g.guestID)).toEqual(['inferred','explicit']);expect(r.populationComplete).toBe(true);expect(r.verifiedMembershipGuestKeys).toEqual([JSON.stringify(['R','g:explicit'])]);expect(fetch).toHaveBeenCalledTimes(1);
});
it('retains named companions and dictionary identity while reconciling duplicate reservations and guest rows',async()=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:[reservation('r1',[],{numberOfGuests:2,guestList:{g1:guest(),g2:{guestName:'Synthetic companion',birthDate:'1990-01-02'}}}),reservation('r1',[guest()],{numberOfGuests:2})]})));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,2);expect(r.populationComplete).toBe(true);expect(r.guests.map(g=>g.guestID).sort()).toEqual(['g1','g2']);
});
it.each([false,true])('reconciles duplicate checkout before DOB and nationality membership, regardless of row order (%s)',async reverse=>{
 const m=await load(),copies=[reservation('R',[guest('A'),guest('B')],{numberOfGuests:1}),reservation('R',[guest('A',{status:'checked_out',birthDate:null}),guest('B')],{numberOfGuests:1})];
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:reverse?copies.reverse():copies})));
 const r=await m.withCloudbedsRequestBudget(async()=>({raw:await m.getCloudbedsReservationRoster(),dob:await m.getCloudbedsInHouseGuestRoster([],date,1),country:await m.getCloudbedsInHouseNationalitySummary([],date)}));
 expect(r.dob.guests.map(g=>g.guestID)).toEqual(['B']);expect(r.dob.departedGuestKeys).toEqual(['g:A']);expect(r.dob.populationComplete).toBe(false);expect(r.country.guests.map(g=>g.guestReference)).toEqual(['guest:B']);expect(r.country.countryContextGaps.identitySourceConfirmed).toBe(false);
 expect(r.raw.rows.find(g=>g.guestID==='A')).toMatchObject({status:'checked_out',birthDate:'1990-01-01'});expect(fetch).toHaveBeenCalledTimes(1);
 const {reconcileDobGuests}=await import('@/server/cloudbeds-dob-snapshot');
 const prior=m.reservationGuestSignals(copies.find(row=>row.guestList.every(g=>g.status==='checked_in'))!);
 const retained=reconcileDobGuests({prior,current:r.dob.guests,evidence:r.dob.evidence,populationComplete:r.dob.populationComplete,departedGuestKeys:r.dob.departedGuestKeys,date,horizonEnd:'2026-11-09',mode:'ROSTER'});
 expect(retained.map(g=>g.guestID)).toEqual(['B']);
});
it.each([false,true])('preserves a legitimate current membership in another reservation (%s)',async reverse=>{
 const m=await load(),copies=[reservation('old',[guest('A',{status:'checked_out'})],{status:'checked_out',startDate:'2026-10-20',endDate:'2026-10-25'}),reservation('current',[guest('A',{birthDate:null})],{startDate:'2026-11-01'})];
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>Response.json({success:true,data:input.pathname.endsWith('/getReservations')?(reverse?copies.reverse():copies):{guestBirthDate:'1990-01-01',guestNationality:'MX',guestCountry:'MX'}})));
 const r=await m.withCloudbedsRequestBudget(async()=>({dob:await m.getCloudbedsInHouseGuestRoster([],date,1),country:await m.getCloudbedsInHouseNationalitySummary([],date)}));
 expect(r.dob.guests).toHaveLength(1);expect(r.dob.guests[0]).toMatchObject({guestID:'A',reservationID:'current',status:'checked_in'});expect(r.dob.departedGuestKeys).toEqual([]);expect(r.country.guests.map(g=>g.guestReference)).toEqual(['guest:A']);
});
it.each([false,true])('keeps checkout when duplicate reservation counts are stale, without a detail retry (%s)',async reverse=>{
 const m=await load(),copies=[reservation('R',[guest('A'),guest('B')]),reservation('R',[guest('A',{status:'checked_out'}),guest('B')])];
 vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{expect(input.pathname).toContain('getReservations');return Response.json({success:true,data:reverse?copies.reverse():copies});}));
 const r=await m.withCloudbedsRequestBudget(async()=>({dob:await m.getCloudbedsInHouseGuestRoster([],date,1),country:await m.getCloudbedsInHouseNationalitySummary([],date)}));
 expect(r.dob.guests.map(g=>g.guestID)).toEqual(['B']);expect(r.dob.departedGuestKeys).toEqual(['g:A']);expect(r.dob.populationComplete).toBe(false);expect(r.country.guests.map(g=>g.guestReference)).toEqual(['guest:B']);expect(fetch).toHaveBeenCalledTimes(1);
});
it('reconciles duplicates across pages and never lets an unversioned detail copy erase departure',async()=>{
 const m=await load(),calls:string[]=[];vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{calls.push(input.pathname);if(input.pathname.endsWith('/getReservation'))return Response.json({success:true,data:reservation('R',[guest('A'),guest('B'),guest('C')])});const first=input.searchParams.get('pageNumber')==='1';return Response.json({success:true,data:first?[reservation('R',[guest('A'),guest('B')],{numberOfGuests:3}),...Array.from({length:99},(_,i)=>reservation('f'+i,[guest('f'+i)]))]:[reservation('R',[guest('A',{status:'checked_out'}),guest('B')],{numberOfGuests:3})]});}));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,101);expect(r.guests.some(g=>g.guestID==='A')).toBe(false);expect(r.guests.filter(g=>g.reservationID==='R').map(g=>g.guestID)).toEqual(['B','C']);expect(r.departedGuestKeys).toEqual(['g:A']);expect(r.populationComplete).toBe(false);expect(calls.filter(p=>p.endsWith('/getReservations'))).toHaveLength(2);expect(calls.filter(p=>p.endsWith('/getReservation'))).toHaveLength(1);
});
it.each([undefined,'2026-11-01','2026-11-02'])('does not infer a subsequent stay from missing, equal or overlapping dates (%s)',async startDate=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:[reservation('R',[guest('A',{status:'checked_out'})],{startDate:'2026-11-01',endDate:'2026-11-04'}),reservation('R',[guest('A')],{startDate,endDate:'2026-11-05'})]})));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,0);expect(r.guests).toEqual([]);expect(r.departedGuestKeys).toEqual(['g:A']);expect(r.populationComplete).toBe(false);
});
it.each([false,true])('preserves an explicitly checked-in subsequent stay segment and its earlier DOB (%s)',async reverse=>{
 const m=await load(),copies=[reservation('R',[guest('A',{status:'checked_out'})],{status:'checked_out',startDate:'2026-10-20',endDate:'2026-10-25'}),reservation('R',[guest('A',{birthDate:null})],{startDate:'2026-11-01',endDate:'2026-11-05'})];
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:reverse?copies.reverse():copies})));
 const r=await m.withCloudbedsRequestBudget(async()=>({dob:await m.getCloudbedsInHouseGuestRoster([],date,1),country:await m.getCloudbedsInHouseNationalitySummary([],date)}));
 expect(r.dob.guests).toHaveLength(1);expect(r.dob.guests[0]).toMatchObject({guestID:'A',status:'checked_in',checkIn:'2026-11-01',birthDate:'1990-01-01'});expect(r.dob.departedGuestKeys).toEqual([]);expect(r.dob.populationComplete).toBe(true);expect(r.country.guests.map(g=>g.guestReference)).toEqual(['guest:A']);expect(fetch).toHaveBeenCalledTimes(1);
});
it.each([false,true])('preserves valid DOB evidence from duplicate current copies without extra enrichment (%s)',async reverse=>{
 const m=await load(),copies=[reservation('R',[guest('A')]),reservation('R',[guest('A',{birthDate:null})])];vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:reverse?copies.reverse():copies})));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,1);expect(r.guests).toHaveLength(1);expect(r.guests[0].birthDate).toBe('1990-01-01');expect(r.populationComplete).toBe(true);expect(fetch).toHaveBeenCalledTimes(1);
});
it.each([['2026-11-03T12:00:00-06:00',true],['2026-11-03T08:00:00-06:00',false],['2026-11-03',false]] as const)('uses precise checkout boundaries without treating mixed precision as proof (%s)',async(startDate,active)=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:[reservation('R',[guest('A',{status:'checked_out'})],{startDate:'2026-11-01T12:00:00-06:00',endDate:'2026-11-03T10:00:00-06:00'}),reservation('R',[guest('A')],{startDate,endDate:'2026-11-05T10:00:00-06:00'})]})));
 const r=await m.getCloudbedsInHouseGuestRoster([],date,active?1:0);expect(r.guests.map(g=>g.guestID)).toEqual(active?['A']:[]);expect(r.departedGuestKeys).toEqual(active?[]:['g:A']);expect(r.populationComplete).toBe(active);
});
it('distinguishes verified zero from mismatch and never resurrects fallback after a complete empty list',async()=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:[]})));
 const zero=await m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([],date,0));expect(zero.succeeded).toBe(true);expect(zero.value).toMatchObject({guests:[],populationComplete:true});
 const mismatch=await m.getCloudbedsInHouseGuestRoster([],date,3);expect(mismatch.populationComplete).toBe(false);
});
it.each([{success:false,message:'At least one of [reservationID, roomID, guestName] is required'},{success:true},{success:true,data:{}},{success:true,data:[null]}])('rejects provider rejection/malformed membership rather than confirming empty: %j',async payload=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json(payload)));const r=await m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([],date,0));expect(r.succeeded).toBe(false);expect(r.value.populationComplete).toBe(false);expect(r.failures.length).toBeGreaterThan(0);await expect(m.getCloudbedsInHouseNationalitySummary([],date)).rejects.toThrow();
});
it('does not infer complete pagination from a short page with a declared missing remainder',async()=>{
 const m=await load(),f=vi.fn(async()=>Response.json({success:true,total:2,data:[reservation()]}));vi.stubGlobal('fetch',f);const r=await m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([],date,1));expect(r.succeeded).toBe(false);expect(r.value.populationComplete).toBe(false);expect(f).toHaveBeenCalledTimes(2);
});
it('fails safely at the existing ten-page bound rather than certifying a truncated population',async()=>{
 const m=await load(),f=vi.fn(async(input:URL)=>{const n=Number(input.searchParams.get('pageNumber'));return Response.json({success:true,data:Array.from({length:100},(_,i)=>reservation('r'+(n*100+i),[guest('g'+(n*100+i))]))});});vi.stubGlobal('fetch',f);const r=await m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([],date,1000));expect(r.succeeded).toBe(false);expect(r.value.populationComplete).toBe(false);expect(f).toHaveBeenCalledTimes(10);
});
it('keeps failed membership from creating negative DOB evidence or running profile fallback',async()=>{
 const m=await load(),fallback={...guest('saved',{birthDate:null}),reservationID:'saved-r',checkIn:'2026-11-01',checkOut:'2026-11-05'} as any;const f=vi.fn(async()=>Response.json({success:false,message:'required parameter'}));vi.stubGlobal('fetch',f);const r=await m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([fallback],date,1));expect(r.succeeded).toBe(false);expect(r.value.evidence['g:saved']).toBe('UNCONFIRMED');expect(r.value.populationComplete).toBe(false);expect(f).toHaveBeenCalledTimes(1);
});
it('keeps explicit checkout evidence and does not remove a guest merely because checkout is today',async()=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,data:[reservation('r1',[guest('stay'),guest('left',{status:'checked_out'})],{numberOfGuests:1,endDate:date})]})));const r=await m.getCloudbedsInHouseGuestRoster([],date,1);expect(r.guests.map(g=>g.guestID)).toEqual(['stay']);expect(r.departedGuestKeys).toEqual(['g:left']);expect(r.populationComplete).toBe(true);
});
it('retains explicit numeric IDs and treats reservation checkout as departure even if a nested status is stale',async()=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async()=>Response.json({success:true,nextPage:false,data:[{...reservation(),reservationID:123,guestList:[guest('x',{guestID:456})]},{...reservation('gone',[guest('departed')]),status:'checked_out'}]})));const r=await m.getCloudbedsInHouseGuestRoster([],date,1);expect(r.guests.map(g=>[g.reservationID,g.guestID])).toEqual([['123','456']]);expect(r.departedGuestKeys).toEqual(['g:departed']);expect(r.populationComplete).toBe(true);
});
it('rejects a detail response belonging to another reservation instead of rebinding its guests',async()=>{
 const m=await load();vi.stubGlobal('fetch',vi.fn(async(input:URL)=>Response.json({success:true,data:input.pathname.endsWith('/getReservations')?[reservation('r1',[],{numberOfGuests:1})]:reservation('other')})));const r=await m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([],date,1));expect(r.succeeded).toBe(false);expect(r.value.guests).toEqual([]);expect(r.value.populationComplete).toBe(false);
});
it.each([429,401])('preserves shared cooldown/authentication failure %s without accepting zero',async status=>{
 const m=await load();vi.useFakeTimers();const f=vi.fn(async()=>Response.json({success:false},{status,headers:{'retry-after':'600'}}));vi.stubGlobal('fetch',f);
 const pending=m.withCloudbedsRequestBudget(()=>m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([],date,0)),{runtimeMs:1000});await vi.runAllTimersAsync();const r=await pending;expect(r.succeeded).toBe(false);expect(r.value.populationComplete).toBe(false);expect(f).toHaveBeenCalledTimes(1);
});
it('bounds a stalled reservation request by the existing deadline',async()=>{
 const m=await load();vi.useFakeTimers();vi.stubGlobal('fetch',vi.fn(async(_url:URL,init:RequestInit)=>new Promise<Response>((_,reject)=>init.signal!.addEventListener('abort',()=>reject(new DOMException('synthetic','AbortError'))))));const pending=m.withCloudbedsRequestBudget(()=>m.captureSupportingRefresh(()=>m.getCloudbedsInHouseGuestRoster([],date,0)),{runtimeMs:1000});await vi.runAllTimersAsync();const r=await pending;expect(r.succeeded).toBe(false);expect(r.value.populationComplete).toBe(false);expect(fetch).toHaveBeenCalledTimes(1);
});
it('persists verified empty membership separately from a failed refresh and retains original DOB confirmation',async()=>{
 let doc:any=null;const history=new Map<string,any>();
 vi.doMock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>structuredClone(scope.includes("inactive-history")?history.get(scope)??null:doc),saveSharedDocument:async(_scope:string,state:any,revision:number)=>{if(_scope.includes("inactive-history")){const document={revision:revision+1,state:structuredClone(state)};history.set(_scope,document);return{ok:true,document};}doc={revision:revision+1,state:structuredClone(state)};return{ok:true,document:doc};}}));
 vi.doMock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
 vi.doMock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:async()=>({guests:[],upcomingBirthdays:[],evidence:{},populationComplete:true,diagnostics:{candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:true,unresolved:0,complete:true}})}));
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-03T18:00:00Z'));
 let mode='success';const urls:string[]=[];vi.stubGlobal('fetch',vi.fn(async(input:URL)=>{urls.push(input.pathname);return Response.json(mode==='failure'?{success:false,message:'At least one of [reservationID, roomID, guestName] is required'}:{success:true,data:mode==='empty'?[]:[reservation()]});}));
 try{
  const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');const input={date,horizonEnd:'2026-11-09',expectedGuests:1,fallbackGuests:[]};
  const first=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(first.refreshSucceeded).toBe(true);expect(first.roster.confirmedAt).not.toBeNull();
  mode='failure';vi.setSystemTime(new Date('2026-11-03T18:10:01Z'));const failed=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(failed.refreshSucceeded).toBe(false);expect(failed.roster.guests).toEqual(first.roster.guests);expect(failed.roster.confirmedAt).toBe(first.roster.confirmedAt);expect(failed.roster.quality.populationComplete).toBe(false);
  mode='empty';vi.setSystemTime(new Date('2026-11-03T18:20:02Z'));const empty=await getCloudbedsDobSnapshot({...input,expectedGuests:0},false,{requireRefreshOutcome:true});expect(empty.refreshSucceeded).toBe(true);expect(empty.roster.guests).toEqual([]);expect(empty.roster.quality.populationComplete).toBe(true);expect(empty.roster.confirmedAt).toBe('2026-11-03T18:20:02.000Z');expect(urls.every(url=>url.endsWith('/getReservations'))).toBe(true);
 }finally{vi.doUnmock('@/server/house-store');vi.doUnmock('@/server/live-source-policy');vi.doUnmock('@/server/cloudbeds-birthday-horizon');}
});
