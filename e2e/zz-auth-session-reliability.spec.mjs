import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
import {randomBytes,randomUUID,scryptSync} from 'node:crypto';

function database(){
 const file=process.env.HOUSEOS_DB_PATH;
 if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||!file||!basename(dirname(file)).startsWith('houseos-e2e-'))throw Error('Disposable local synthetic database required');
 const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');return db;
}
async function signIn(page,code='01',pin='2468'){
 await page.getByRole('textbox').fill(code);
 for(const digit of pin)await page.getByRole('button',{name:digit,exact:true}).click();
 await page.getByRole('button',{name:'ENTER',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Activity + Event Builder',exact:true})).toBeVisible();
}
const focus=page=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
test('provider outage preserves the Event draft, fails closed and separates real session loss and identities',async({page})=>{
 test.setTimeout(120_000);
 let setup=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});expect([200,409]).toContain(setup.status());
 await page.request.post('/api/auth/logout');
 const db=database(),owner=db.prepare('SELECT id,active,pin_salt,pin_hash FROM users WHERE user_code=?').get('01'),otherId=randomUUID(),salt=randomBytes(16).toString('hex');
 try{
  db.prepare('DELETE FROM users WHERE user_code=?').run('99');
  db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?,?)').run(otherId,'99','B3 E2E Manager','General Manager',salt,scryptSync('4826',salt,32).toString('hex'),1,new Date().toISOString());
  const row=db.prepare('SELECT * FROM shared_documents WHERE scope=?').get('tools'),state=row?JSON.parse(row.state_json):{scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:[],eventPlans:[],standards:[],checklists:[],marketingItems:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
  state.calendarEvents=[...state.calendarEvents.filter(x=>x.id!=='B3-E2E-EVENT'),{id:'B3-E2E-EVENT',title:'B3 isolated Event',type:'EVENT',date:'2026-10-14',start:'20:00',end:'22:00',location:'Synthetic Bar',owner:'Management',status:'DRAFT',guestFacing:true}];
  state.eventPlans=[...state.eventPlans.filter(x=>x.eventId!=='B3-E2E-EVENT'),{id:'B3-E2E-PLAN',eventId:'B3-E2E-EVENT',status:'DRAFT',intention:'Canonical baseline',guestPromise:'Synthetic promise',propertyExpression:'',experienceStandards:[],antiStandards:[],decisionRules:[],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',performance:{}}];
  db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json').run('tools',(row?.revision||0)+1,JSON.stringify(state),new Date().toISOString(),'B3 synthetic fixture');
  await page.goto('/tools/events?event=B3-E2E-EVENT');await signIn(page);
  const intention=page.getByRole('textbox',{name:'Intention',exact:true}),warning=page.getByRole('alert',{name:'Session verification unavailable',exact:true}),draft='Unsaved B3 Event intention';await intention.fill(draft);
  for(const status of [401,403,503,520,521]){
   const infrastructure=status===401||status===403;
   await page.route('**/api/auth/status',route=>route.fulfill({status,contentType:infrastructure?'text/html':'application/json',body:infrastructure?'<h1>Infrastructure access denied</h1>':JSON.stringify({code:'AUTH_PROVIDER_UNAVAILABLE'})}));
   await focus(page);await expect(warning).toBeVisible();await expect(page.getByRole('heading',{name:'Enter the house.',exact:true})).toHaveCount(0);
   expect(await page.getByPlaceholder('Why are we doing this?').inputValue()).toBe(draft);
   expect(await page.getByPlaceholder('Why are we doing this?').evaluate(el=>Boolean(el.closest('[inert]')))).toBe(true);
   const blocked=await page.evaluate(()=>fetch('/api/shared/tools',{method:'PUT',body:'{}'}).then(r=>String(r.status)).catch(e=>e.message));expect(blocked).toContain('not saved');
   if(status===401)await page.screenshot({path:test.info().outputPath('infrastructure-401-paused.png')});
   await page.unroute('**/api/auth/status');await page.getByRole('button',{name:'Retry verification',exact:true}).click();await expect(warning).toHaveCount(0);await expect(intention).toHaveValue(draft);
  }
  await page.route('**/api/auth/status',()=>{});await focus(page);await expect(warning).toBeVisible({timeout:15_000});expect(await page.getByPlaceholder('Why are we doing this?').inputValue()).toBe(draft);
  await page.unroute('**/api/auth/status');await page.getByRole('button',{name:'Retry verification',exact:true}).click();await expect(intention).toHaveValue(draft);
  await page.getByRole('button',{name:'Save draft',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Event plan saved to shared state.'})).toBeVisible();
  const saved=await page.evaluate(async()=>{const response=await fetch('/api/shared/tools',{cache:'no-store'});return{status:response.status,body:await response.json()}});expect(saved.status).toBe(200);expect(saved.body.state.eventPlans.find(row=>row.eventId==='B3-E2E-EVENT')?.intention).toBe(draft);
  await page.reload();await expect(intention).toHaveValue(draft);
  // No unsaved edit from one immutable Auth identity may reach another user.
  await intention.fill('Owner-only unsaved draft');await page.getByRole('button',{name:'Logout',exact:true}).click();await signIn(page,'99','4826');await expect(intention).toHaveValue(draft);
  await page.getByRole('button',{name:'Logout',exact:true}).click();await signIn(page);
  for(const action of ['expire','revoke','deactivate','changed-credentials']){
   await intention.fill('Unsaved before '+action);
   // The real browser accepts Secure localhost cookies. APIRequestContext does
   // not share that localhost exception: explicitly test the SAME actual token,
   // rather than obtaining a trivial 401 by accidentally omitting all cookies.
   const sessionToken=(await page.context().cookies()).find(row=>row.name==='houseos_session')?.value;expect(sessionToken).toBeTruthy();
   const sessionHeaders={cookie:`houseos_session=${sessionToken}`},verified=await page.request.get('/api/auth/status',{headers:sessionHeaders});expect(verified.status()).toBe(200);expect((await verified.json()).authenticated).toBe(true);
   if(action==='expire')db.prepare('UPDATE sessions SET expires_at=? WHERE user_id=?').run(new Date().toISOString(),owner.id);
   if(action==='revoke')db.prepare('DELETE FROM sessions WHERE user_id=?').run(owner.id);
   if(action==='deactivate')db.prepare('UPDATE users SET active=0 WHERE id=?').run(owner.id);
   if(action==='changed-credentials')db.prepare('UPDATE users SET pin_hash=? WHERE id=?').run('synthetic-invalid-credential',owner.id);
   await focus(page);await expect(page.getByText('Your session has ended.',{exact:false})).toBeVisible();await expect(intention).toHaveCount(0);
   expect((await page.request.put('/api/shared/tools',{headers:sessionHeaders,data:{state:{people:[]},expectedRevision:0}})).status()).toBe(401);
   if(action==='deactivate')db.prepare('UPDATE users SET active=1 WHERE id=?').run(owner.id);
   if(action!=='changed-credentials')await signIn(page);
  }
 }finally{
  // Fault injection must not leave the next file's real login fixture broken.
  db.prepare('UPDATE users SET active=?,pin_salt=?,pin_hash=? WHERE id=?').run(owner.active,owner.pin_salt,owner.pin_hash,owner.id);
  db.close();
 }
});
