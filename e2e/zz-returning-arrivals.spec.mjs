import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

const propertyId='8335835769864192',pmsScope=`canonical:${propertyId}:pms-today`,guestScope=`canonical:${propertyId}:guests-current-v5`;
function world(){
 const at=new Date().toISOString(),date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),end=new Date(Date.parse(date+'T12:00:00Z')+4*86400000).toISOString().slice(0,10);
 const guests=Array.from({length:10},(_,i)=>({reservationID:'ARRIVAL-'+i,guestID:'PERSON-'+i,guestName:'Arrival Example '+i,status:'confirmed',checkIn:date,checkOut:end,returning:i===0?true:i===9?false:null,stayCount:i===0?3:i===9?1:null,lastStayDate:i===0?'2026-09-10':null,...([0,9].includes(i)?{returningHistory:{checkedAt:at,confirmedAt:at}}:{})}));
 const stays=guests.map(g=>({reservationID:g.reservationID,guestName:g.guestName,guestCount:g.guestID==='PERSON-2'?3:1,guestCountEstimated:false,occupiedUnits:1,roomID:null,roomName:null,assignedRooms:[],status:g.status,checkIn:date,checkOut:end,estimatedArrivalTime:null}));
 return{at,date,end,guests,stays,house:[],baseline:null};
}
function dbOpen(){const file=process.env.HOUSEOS_DB_PATH;if(!file||!basename(dirname(file)).startsWith('houseos-e2e-')||process.env.SUPABASE_URL||process.env.VERCEL_ENV)throw Error('Disposable synthetic SQLite only');return new DatabaseSync(file);}
function saveWorld(w,{brief=true}={}){
 const db=dbOpen(),at=new Date().toISOString(),saved=db.prepare('SELECT state_json FROM shared_documents WHERE scope=?').get(pmsScope),original=saved?JSON.parse(saved.state_json):{data:{counts:{}}};
 const today={...original.data,ok:true,source:'cloudbeds',property:{id:propertyId,name:'Synthetic Apapacho'},date:w.date,asOf:at,arrivals:w.stays,inHouse:w.house,counts:{...original.data.counts,arrivals:w.stays.length,inHouseReservations:w.house.length,inHouseGuests:w.house.reduce((n,s)=>n+s.guestCount,0)}};
 const intel={ok:true,source:'CLOUDBEDS_PMS',date:w.date,asOf:at,guests:w.guests,returningGuestsBasis:'COMPLETED_PRIOR_GUEST_ID_STAYS',returningHistoryPropertyID:propertyId,returningGuestsStatus:'PARTIAL',historyEnriched:0,nationalities:{countries:[],totalGuests:w.guests.length,representedGuests:0,unknownGuests:w.guests.length},birthdayHorizonDays:7,upcomingBirthdays:[]};
 const put=db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=revision+1,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by');
 for(const [domain,data]of [['pms-today',today],['guests-current-v5',intel]])put.run(`canonical:${propertyId}:${domain}`,JSON.stringify({schemaVersion:1,domain,source:'CLOUDBEDS_PMS',propertyId,serviceDate:w.date,syncedAt:at,data,attempts:1}),at,'Synthetic arrival source');
 if(brief){const edition={version:1,date:w.date,generatedAt:w.at,sourceSnapshotGeneratedAt:w.at,data:{guests:w.baseline?{returningArrivalsBaseline:w.baseline}:{},today:null,turnover:null},operationalView:{version:1,sections:[{title:'Synthetic frozen edition',paragraphs:['Keep this original paragraph.']}],commitments:[],successConditions:[]}};put.run('published-daily-house-brief:'+w.date,JSON.stringify(edition),w.at,'Synthetic immutable brief');}
 db.close();
}
function briefBytes(date){const db=dbOpen(),row=db.prepare('SELECT revision,state_json FROM shared_documents WHERE scope=?').get('published-daily-house-brief:'+date);db.close();return JSON.stringify(row);}
const region=page=>page.getByRole('region',{name:'Returning guests',exact:true});

for(const role of ['Reception','Owner'])for(const width of [1280,390])test(`saved returning arrivals ${role} at ${width}: initial, history recovery, booking, check-in, reopen`,async({page,baseURL},info)=>{
 await signInGuestPanelPreview(page,baseURL,role);await page.setViewportSize({width,height:950});await page.route('https://**/*',r=>r.abort());
 const w=world();w.baseline={version:1,propertyId,date:w.date,sourceAsOf:w.at,reservationIds:w.stays.map(s=>s.reservationID),reservationsComplete:true,profilesComplete:false,members:w.guests.map(g=>({key:JSON.stringify([g.reservationID,g.guestID,g.checkIn,g.checkOut]),history:g.returning===true?'RETURNING':g.returning===false?'FIRST_STAY':'UNKNOWN'}))};saveWorld(w);const frozen=briefBytes(w.date),mutations=[];
 page.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname.includes('/api/integrations/cloudbeds/'))mutations.push(r.method());});
 await page.goto('/app');const card=region(page);await expect(card.getByText('Welcome back · Arrival Example 0',{exact:true})).toBeVisible();await expect(card).toContainText('8 guests remain unknown.');await expect(card).toContainText('2 guest profiles still missing.');await expect(card.getByRole('status')).not.toContainText('0 confirmed');
 const pair=page.locator('[data-front-desk-guest-panels]'),moments=page.locator('[data-guest-moments-host]');await expect(moments).toBeVisible();const a=await moments.boundingBox(),b=await card.boundingBox();if(width===1280){expect(Math.abs(a.y-b.y)).toBeLessThan(3);expect(b.x).toBeGreaterThan(a.x);}else expect(b.y).toBeGreaterThanOrEqual(a.y+a.height);expect(await pair.count()).toBe(1);
 const recoveredAt=new Date().toISOString();w.guests[1]={...w.guests[1],returning:true,stayCount:2,lastStayDate:'2026-10-10',returningHistory:{checkedAt:recoveredAt,confirmedAt:recoveredAt}};
 const late={...w.guests[0],reservationID:'LATE-RESERVATION',guestID:'LATE-PERSON',guestName:'Late Arrival Example'};w.guests.push(late);w.stays.push({...w.stays[0],reservationID:late.reservationID,guestName:late.guestName});saveWorld(w,{brief:false});await page.reload();
 await expect(card).toContainText('History now confirmed');await expect(card).toContainText('Added since brief');await expect(card.getByText('Welcome back · Late Arrival Example',{exact:true})).toBeVisible();
 const article=card.locator('article').filter({hasText:'Welcome back · Arrival Example 1'});await expect(article).toContainText('History now confirmed');await expect(article).not.toContainText('Added since brief');
 w.house=[{...w.stays[0],status:'checked_in'}];w.stays=w.stays.filter(s=>!['ARRIVAL-3','ARRIVAL-4'].includes(s.reservationID)).map(s=>s.reservationID==='ARRIVAL-0'?{...s,status:'checked_in'}:s);w.guests=w.guests.map(g=>g.reservationID==='ARRIVAL-0'?{...g,status:'checked_in'}:g);saveWorld(w,{brief:false});await page.reload();
 const house=card.locator('details').filter({has:page.locator('summary').filter({hasText:/^Already in house/})});await house.locator('summary').focus();await house.locator('summary').press('Enter');await expect(house.getByText('Welcome back · Arrival Example 0',{exact:true})).toBeVisible();await expect(card.getByText('Welcome back · Arrival Example 0',{exact:true})).toHaveCount(1);await expect(card).not.toContainText('Arrival Example 3');
 await card.getByText('Source and definition',{exact:true}).click();await expect(card).toContainText('Arrival membership');expect(briefBytes(w.date)).toBe(frozen);expect(mutations).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
 await card.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(`returning-arrivals-${role}-${width}.png`)});await page.reload();await expect(card.getByText('Welcome back · Arrival Example 1',{exact:true})).toBeVisible();expect(briefBytes(w.date)).toBe(frozen);
});
test('legacy brief does not delay today’s preexisting arrivals or fabricate Added since brief',async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL,'Reception');const w=world();saveWorld(w);const original=briefBytes(w.date);await page.route('https://**/*',r=>r.abort());await page.goto('/app');const card=region(page);await expect(card.getByText('Welcome back · Arrival Example 0',{exact:true})).toBeVisible();await card.getByText('Source and definition',{exact:true}).click();await expect(card).toContainText('no usable returning-arrivals baseline');expect(briefBytes(w.date)).toBe(original);await expect(card).not.toContainText('Added since brief');
});
