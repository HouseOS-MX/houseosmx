export function guestPanelFixture(kind='partial',now=new Date()){
 const at=now.toISOString(),date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const day=n=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const guest=(id,name,extra={})=>({reservationID:'SYN-RES-'+id,guestID:'SYN-GUEST-'+id,guestName:name,status:'checked_in',checkIn:day(-2),checkOut:day(4),birthDate:null,birthdayDate:null,birthdayInDays:null,returning:null,stayCount:null,lastStayDate:null,balance:null,currency:null,nationalityCode:null,nationalityName:null,...extra});
 const today=guest('TODAY','Alex Example',{birthDate:'2000'+date.slice(4),birthdayDate:date,birthdayInDays:0,returning:true,stayCount:3,lastStayDate:day(-60)}),soon=guest('SOON','Sam Example',{birthDate:'2000'+day(1).slice(4),birthdayDate:day(1),birthdayInDays:1,returning:true,stayCount:2,lastStayDate:day(-40)});
 const key=g=>g.reservationID+':'+g.guestID;
 const record=(g,patch={})=>({key:key(g),kind:'BIRTHDAY',reservationID:g.reservationID,guestID:g.guestID,guestName:g.guestName,birthdayDate:g.birthdayDate,operatingDate:date,createdAt:at,status:'OBSERVING',observations:[],personalizationRetention:'ALLOWED',sourceFacts:{source:'CLOUDBEDS',...g,capturedAt:at},...patch});
 const history=Object.fromEntries([1,2,3].map(i=>{const g=guest('HISTORY-'+i,'Historical Example '+i,{birthdayDate:day(-i-5)});return[key(g),record(g,{status:'COMPLETED',completion:{disposition:'COMPLETED',completedAt:at,completedBy:'Synthetic Reception'}})];}));
 const active=kind==='active',complete=kind==='complete';
 const guests=active?[today,soon,guest('UNKNOWN','Unconfirmed Example')]:complete?[guest('NEW','First Visit Example',{returning:false,stayCount:1})]:Array.from({length:107},(_,i)=>guest('UNKNOWN-'+i,'Unknown Example '+i));
 const source={ok:true,source:'SYNTHETIC_PREVIEW',date,asOf:at,guests,birthdays:active?[today]:[],upcomingBirthdays:active?[today,soon]:[],birthdayHorizonDays:7,historyEnriched:active?2:complete?1:0,returningGuestsStatus:complete?'LIVE':'PARTIAL',returningGuestsBasis:'COMPLETED_PRIOR_GUEST_ID_STAYS',dobSync:{status:complete?'COMPLETE':'PARTIAL',lastConfirmedAt:at,horizonConfirmedAt:at,todayCheck:{scope:'VERIFIED_CURRENT_GUESTS',date,lastAttemptAt:at,confirmedAt:at,status:'COMPLETE',partialCoverage:!complete},quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}},guestDataCoverage:{expectedGuests:guests.length,dobKnown:active?2:complete?1:0,dobUnknown:active?1:complete?0:107,dobCoverageStatus:complete?'AVAILABLE':'PARTIAL',populationComplete:true,birthdayAlertsComplete:complete}};
 const state={...history};
 if(active)state[key(today)]=record(today,{status:'AWAITING_APPROVAL',observations:[{id:'SYN-OBS',sourceFunction:'Front Desk',actor:'Synthetic Reception',createdAt:at,actualContext:'PRIVATE',socialContext:'PRIVATE',note:'Prefers a quiet greeting.'}],decision:{fact:'Guest prefers a quiet greeting.',recommendation:'Keep the plan personal and low key.',plan:'A small greeting at the agreed time.',owner:'Synthetic Reception',readyBy:'18:00 CDMX',estimatedSpendMxn:450,legacySpendUnknown:false,decidedAt:at,decidedBy:'Synthetic Reception',work:[],generatedTaskIds:[]}});
 return {source,state,date,at,celebrations:{phase:kind==='unavailable'?'UNAVAILABLE':'CURRENT',date,candidates:[],reason:'Synthetic saved eligibility'}};
}

export async function signInGuestPanelPreview(page,baseURL,role='Owner'){
 if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL))throw Error('Local synthetic preview only');
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Preview Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 if(!login.ok())throw Error('Synthetic preview login failed');
 const cookie=login.headers()['set-cookie']?.match(/houseos_session=([^;]+)/)?.[1];if(!cookie)throw Error('Synthetic session missing');
 await page.context().addCookies([{name:'houseos_session',value:cookie,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 if(role!=='Owner'){
  const users=await(await page.request.get('/api/auth/users')).json(),userCode=users.nextUserCode;
  const created=await page.request.post('/api/auth/users',{data:{displayName:'Synthetic Preview Reception '+userCode,userCode,pin:'7755',role:'Reception',permissions:'ROLE_DEFAULT',properties:['8335835769864192']}});if(!created.ok())throw Error('Synthetic Reception creation failed: '+await created.text());
  const signed=await page.request.post('/api/auth/login',{data:{userCode,pin:'7755'}}),token=signed.headers()['set-cookie']?.match(/houseos_session=([^;]+)/)?.[1];if(!signed.ok()||!token)throw Error('Synthetic Reception login failed');
  await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 }
}

export async function installGuestPanelFixture(page,fixture,kind){
 const requests=[],writes=[];
 await page.route('https://**/*',route=>route.abort());
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',async route=>{requests.push(route.request().url());if(kind==='unavailable')await route.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable birthday and prior-stay evidence'}});else await route.fulfill({json:new URL(route.request().url()).searchParams.get('view')==='returning-arrivals'?returningArrivalsPanelFixture(fixture):fixture.source});});
 await page.route('**/api/guest-moments',async route=>{if(route.request().method()!=='GET'){writes.push(route.request().method());return route.fulfill({status:403,json:{ok:false,error:'This visual fixture never records guest actions'}});}requests.push(route.request().url());return route.fulfill({json:{ok:true,state:fixture.state,celebrations:fixture.celebrations}});});
 return {requests,writes};
}

/** Explicit saved-arrival contract for presentation-only fixtures; no production guest matching. */
export function returningArrivalsPanelFixture(fixture){
 const {source,date,at}=fixture,members=source.guests.map(g=>({key:JSON.stringify([g.reservationID,g.guestID,date,g.checkOut]),reservationID:g.reservationID,guestID:g.guestID,guestName:g.guestName,checkIn:date,checkOut:g.checkOut,history:g.returning===true?'RETURNING':g.returning===false?'FIRST_STAY':'UNKNOWN',confirmedAt:g.returning===null?null:at,retained:false,stayCount:g.stayCount,lastStayDate:g.lastStayDate,change:null}));
 const lane={reservations:members.map(g=>({reservationID:g.reservationID,guestName:g.guestName,status:'confirmed',guestCount:1,estimatedArrivalTime:null,missingProfiles:0})),members,returning:members.filter(g=>g.history==='RETURNING'),expectedGuests:members.length,identifiedGuests:members.length,pendingHistory:members.filter(g=>g.history==='UNKNOWN').length,missingProfiles:0,knownFirstStays:members.filter(g=>g.history==='FIRST_STAY').length,membershipComplete:true,profilesComplete:true};lane.complete=lane.pendingHistory===0;lane.confirmedReturning=lane.returning.length||lane.complete?lane.returning.length:null;
 return{ok:true,version:1,propertyId:'8335835769864192',date,sourceAsOf:at,historySourceAsOf:at,freshness:'CURRENT',membershipFreshness:'CURRENT',historySource:'AVAILABLE',baseline:{status:'UNAVAILABLE',publishedAt:null,sourceAsOf:null},arriving:lane,inHouse:{...lane,reservations:[],members:[],returning:[],expectedGuests:0,identifiedGuests:0,pendingHistory:0,missingProfiles:0,knownFirstStays:0,confirmedReturning:0,complete:true}};
}
