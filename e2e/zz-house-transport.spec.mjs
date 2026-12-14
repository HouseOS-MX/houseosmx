import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
import {randomBytes,randomUUID,scryptSync,createHash} from 'node:crypto';

test('compact House saves preserve complete history across reload and authorized roles',async({page})=>{
 test.setTimeout(120_000);
 const file=process.env.HOUSEOS_DB_PATH;
 if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||!file||!basename(dirname(file)).startsWith('houseos-e2e-'))throw Error('Disposable local synthetic database required');
 expect((await page.request.post('/api/auth/bootstrap',{data:{displayName:'H1B synthetic Owner',pin:'2468'}})).ok()).toBe(true);
 const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts().map(x=>[x.type,x.value]));
 const date=new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);if(Number(parts.hour)<7)date.setUTCDate(date.getUTCDate()-1);const operatingDate=date.toISOString().slice(0,10);
 const archive=Array.from({length:37},(_,d)=>({operatingDate:new Date(date-86400000*(d+1)).toISOString().slice(0,10),archivedAt:'2026-09-01T13:00:00Z',tasks:Array.from({length:d<11?449:448},(_,i)=>({id:'SYNTHETIC-'+((d*449+i)%1068),title:'Synthetic repeated daily snapshot',status:'OPEN'}))}));
 const state={operatingDate,rooms:{},roomControls:{},tasks:[],eventControls:{},eventItems:[],eventPreflight:{},auditTrail:[],guestCases:[],payments:[],standardAudits:[],handovers:[],cashRequests:[],cashSources:{},publishedRoster:null,fixturePadding:''};
 state.fixturePadding='o'.repeat(983990-Buffer.byteLength(JSON.stringify(state)));
 archive[0].fixturePadding='h'.repeat(14920763-Buffer.byteLength(JSON.stringify({...state,developmentTaskArchive:archive.map((x,i)=>i?x:{...x,fixturePadding:''})})));
 const digest=()=>createHash('sha256').update(JSON.stringify(JSON.parse(db.prepare("select state_json from shared_documents where scope='house'").get().state_json).developmentTaskArchive)).digest('hex');
 db.prepare('insert into shared_documents values(?,?,?,?,?)').run('house',1,JSON.stringify({...state,developmentTaskArchive:archive}),new Date().toISOString(),'H1B synthetic fixture');
 const ownerId=db.prepare("select id from users where user_code='01'").get().id;
 db.prepare('insert into shared_documents values(?,?,?,?,?)').run('access',1,JSON.stringify({assignments:{[ownerId]:{userId:ownerId,permissions:'ALL',properties:'ALL',updatedAt:new Date().toISOString(),updatedBy:'H1B synthetic fixture'}}}),new Date().toISOString(),'H1B synthetic fixture');
 for(const [code,role] of [['02','General Manager'],['03','Cleaning']]){const salt=randomBytes(16).toString('hex');db.prepare('insert into users values(?,?,?,?,?,?,?,?)').run(randomUUID(),code,'H1B synthetic '+role,role,salt,scryptSync('4826',salt,32).toString('hex'),1,new Date().toISOString());}
 const before=digest(),sizes=[],pending=[];
 page.on('response',response=>{if(new URL(response.url()).pathname==='/api/shared/house')pending.push((async()=>{const request=response.request();const body=await response.body();sizes.push({method:request.method(),status:response.status(),requestBytes:Buffer.byteLength(request.postData()||''),responseBytes:body.length});const data=JSON.parse(body);expect(data.state??data.current?.state??{}).not.toHaveProperty('developmentTaskArchive');if(request.method()==='PUT')expect(request.postData()).not.toContain('\"developmentTaskArchive\"');})());});
 async function signIn(code,pin){await page.getByRole('textbox').fill(code);for(const digit of pin)await page.getByRole('button',{name:digit,exact:true}).click();await page.getByRole('button',{name:'ENTER',exact:true}).click();await expect(page.getByText('HOUSE SHARED',{exact:false})).toBeVisible();
  // Match the existing local E2E harness: Node's request client does not apply
  // Chrome's localhost exception for Production Secure cookies. Local fixture only.
  const cookies=await page.context().cookies();await page.context().addCookies(cookies.filter(c=>c.name==='houseos_session').map(c=>({...c,secure:false})));
 }
 try{
  await page.request.post('/api/auth/logout');await page.goto('/operations/standards');await signIn('01','2468');
  await page.getByRole('group',{name:'Standards sections'}).getByRole('button',{name:'Verification',exact:true}).click();
  await page.getByText('Patina or neglect',{exact:true}).click();
  const saved=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/shared/house'&&r.request().method()==='PUT');await page.getByRole('button',{name:'Log condition as Neglect',exact:true}).click();expect((await saved).ok()).toBe(true);await expect(page.getByText('HOUSE SHARED',{exact:false})).toBeVisible();
  await page.goto('/operations/audit');await expect(page.getByText('Condition classified as Neglect',{exact:true})).toBeVisible();await page.reload();await expect(page.getByText('Condition classified as Neglect',{exact:true})).toBeVisible();expect(digest()).toBe(before);
  const envelope=await (await page.request.get('/api/shared/house')).json();const changed={...envelope.state,auditTrail:[{id:'H1B-OLD-CLIENT',type:'AUDIT',actor:'H1B synthetic Owner',record:'Old client compatibility',time:'12:00'},...envelope.state.auditTrail],developmentTaskArchive:[]};
  const oldSave=await page.request.put('/api/shared/house',{data:{state:changed,expectedRevision:envelope.revision}});expect(oldSave.ok()).toBe(true);expect((await oldSave.json()).state).not.toHaveProperty('developmentTaskArchive');expect(digest()).toBe(before);
  const conflict=await page.request.put('/api/shared/house',{data:{state:changed,expectedRevision:envelope.revision}});expect(conflict.status()).toBe(409);const conflictBytes=Buffer.byteLength(await conflict.text());expect(await conflict.text()).not.toContain('developmentTaskArchive');expect(digest()).toBe(before);
  const history=await page.request.get('/api/house/development-archive?entry=0&limit=25');expect(history.ok()).toBe(true);const historyPage=await history.json();expect(historyPage.entryCount).toBe(37);expect(historyPage.taskCount).toBe(449);expect(historyPage.tasks).toEqual(archive[0].tasks.slice(0,25));expect((await page.request.get('/api/house/development-archive?limit=26')).status()).toBe(400);
  await page.getByRole('button',{name:'Logout',exact:true}).click();await signIn('02','4826');await expect(page.getByText('Condition classified as Neglect',{exact:true})).toBeVisible();await expect(page.getByText('Old client compatibility',{exact:true})).toBeVisible();await page.reload();await expect(page.getByText('Old client compatibility',{exact:true})).toBeVisible();expect((await page.request.get('/api/house/development-archive?limit=1')).ok()).toBe(true);
  await page.screenshot({path:test.info().outputPath('manager-canonical-readback.png'),fullPage:true});
  const access=JSON.parse(db.prepare("select state_json from shared_documents where scope='access'").get().state_json),managerId=db.prepare("select id from users where user_code='02'").get().id;
  access.assignments[managerId]={userId:managerId,permissions:['SYSTEM_MEMORY'],properties:['DIFFERENT-SYNTHETIC-PROPERTY']};db.prepare("update shared_documents set state_json=? where scope='access'").run(JSON.stringify(access));expect((await page.request.get('/api/house/development-archive?limit=1')).status()).toBe(403);
  await page.request.post('/api/auth/logout');expect((await page.request.post('/api/auth/login',{data:{userCode:'03',pin:'4826'}})).ok()).toBe(true);
  await page.context().addCookies((await page.context().cookies()).filter(c=>c.name==='houseos_session').map(c=>({...c,secure:false})));
  expect((await page.request.get('/api/house/development-archive?limit=1')).status()).toBe(403);await page.request.post('/api/auth/logout');expect((await page.request.get('/api/house/development-archive?limit=1')).status()).toBe(401);
  await Promise.all(pending);expect(digest()).toBe(before);
  await test.info().attach('transport-and-preservation',{body:JSON.stringify({sizes,oldClientSaveResponse:Buffer.byteLength(await oldSave.text()),conflictResponse:conflictBytes,boundedHistoryResponse:Buffer.byteLength(await history.text()),archiveDays:37,snapshots:16587,archiveSha256Before:before,archiveSha256After:digest(),ownerWorkflow:'PASS',managerReadback:'PASS',deniedRole:'PASS'},null,2),contentType:'application/json'});
 }finally{db.close();}
});
