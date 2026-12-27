import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
import sharp from 'sharp';

test('Cash expense posts once and the receipt survives reload without an advance',async({page,browser,baseURL})=>{
 test.setTimeout(110000);
 const path=process.env.HOUSEOS_DB_PATH;
 if(!path||!basename(dirname(path)).startsWith('houseos-e2e-')||!baseURL.startsWith('http://127.0.0.1:')||process.env.VERCEL||process.env.SUPABASE_URL)throw Error('Local synthetic only');
 const db=new DatabaseSync(path),scope='accounting-expenses:8335835769864192';
 const before=db.prepare('SELECT * FROM shared_documents WHERE scope=?').get(scope);
 const cash=()=>JSON.parse(db.prepare("SELECT state_json FROM shared_documents WHERE scope='house'").get()?.state_json||'{}').cashRequests??[];
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const desc='Synthetic cash test '+Date.now();
 const posts=[];
 page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/api/money/expenses'))posts.push(req.postDataJSON())});
 try{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/operations/money?tab=expenses');
  await expect(page.getByRole('heading',{name:'Saved expenses',exact:true})).toBeVisible();
  await page.locator('header.topbar').getByRole('button',{name:'+ Cash expense',exact:true}).click();
  const form=page.getByRole('form',{name:'Cash expense',exact:true});
  await expect(form).toBeVisible();
  const initial=cash();
  await form.getByLabel('Amount MXN').fill('100000');
  await expect(form.getByText(/Maximum MX/)).toBeVisible();
  await expect(form.getByRole('button',{name:'Review amount'})).toBeDisabled();
  await form.getByLabel('Amount MXN').fill('1250.75');
  await form.getByLabel('Cash source').selectOption('RECEPTION_DRAWER');
  await form.getByLabel('Description').fill(desc);
  await form.getByLabel('Expense category').selectOption('Operations / Cleaning Housekeeping / Cleaning Supplies');
  await form.getByLabel('P&L treatment').selectOption('PNL_COST');
  await form.getByLabel('Receipt reference').fill(desc);
  const buffer=await sharp({create:{width:24,height:22,channels:3,background:'#39815e'}}).jpeg().toBuffer();
  await form.getByLabel('Receipt photo').setInputFiles({name:'sample.jpg',mimeType:'image/jpeg',buffer});
  await form.getByRole('button',{name:'Review amount'}).click();
  await expect(form.getByText(/one thousand two hundred fifty pesos/)).toBeVisible();
  const post=form.getByRole('button',{name:'Post MX$1,250.75',exact:true});
  await form.getByLabel('Re-enter amount').fill('12500');await expect(post).toBeDisabled();
  expect(posts).toHaveLength(0);
  await form.getByLabel('Re-enter amount').fill('1250.75');
  await expect(form.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).resolves.toBe(true);
  await post.click();
  await expect(page.getByText(/This amount is now included in P&L costs/)).toBeVisible();
  expect(posts).toHaveLength(1);
  const row=page.locator('tr').filter({hasText:desc});
  await expect(row).toHaveCount(1);await expect(row).toContainText('Reception drawer');
  await page.reload();await expect(row).toHaveCount(1);
  // The production build sets a Secure cookie. Use the actual signed-in browser
  // for the receipt and retries, including on the local HTTP loopback runner.
  const link=row.getByRole('link',{name:'View receipt'});
  const [receipt,tab]=await Promise.all([
   page.context().waitForEvent('response',r=>r.url().includes('/api/money/cash?expenseId=')),
   page.waitForEvent('popup'),link.click()
  ]);
  expect(receipt.status()).toBe(200);expect(receipt.headers()['content-type']).toBe('image/jpeg');
  await expect.poll(()=>tab.locator('img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  await tab.close();
  expect(cash()).toEqual(initial);
  const upload=()=>page.evaluate(async bytes=>{
   const retry=await fetch('/api/money/cash',{method:'POST',headers:{'content-type':'image/jpeg'},body:new Uint8Array(bytes)});
   return {status:retry.status,path:(await retry.json()).path};
  },Array.from(buffer));
  const first=await upload();
  expect(first).toMatchObject({status:200,path:expect.stringMatching(/receipt\.jpg$/)});
  expect(await upload()).toEqual(first);
  const submit=data=>page.evaluate(async payload=>{
   const result=await fetch('/api/money/expenses',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
   return {status:result.status,body:await result.json()};
  },data);
  const duplicate=await submit({...posts[0],operationId:'separate-'+Date.now(),expectedRevision:(before?.revision??0)+1,values:{...posts[0].values,reference:'other',description:'different'}});
  expect(duplicate.status).toBe(409);expect(duplicate.body.error).toMatch(/duplicate/i);
  const replay=await submit(posts[0]);
  expect(replay.status).toBe(200);expect(replay.body.replayed).toBe(true);
  await page.setViewportSize({width:960,height:1280});
  await page.goto('/operations/money?tab=pnl');
  const costs=page.getByRole('table',{name:'Recorded expenses by saved category'}).getByRole('row').filter({hasText:'Total recorded P&L costs'});
  await expect(costs).toContainText('1,250.75');
  // Keep the Owner's existing entry in scope while testing a second login.
  const loginCode=await page.evaluate(async()=>{
   const r=await fetch('/api/auth/users',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({displayName:'Synthetic desk cash poster',role:'Reception',pin:'8374',permissions:'ROLE_DEFAULT',properties:['8335835769864192']})});
   if(!r.ok)throw Error('Synthetic staff setup failed '+r.status);
   return (await r.json()).user.userCode;
  });
  const staff=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true});
  const staffDesc='Desk cleaning supplies '+Date.now();
  try{
   const desk=await staff.newPage();
   const login=await desk.request.post('/api/auth/login',{data:{userCode:loginCode,pin:'8374'}});
   expect(login.ok()).toBe(true);
   const moneyReads=[];
   desk.on('request',req=>{if(req.method()==='GET'&&new URL(req.url()).pathname.startsWith('/api/money/'))moneyReads.push(new URL(req.url()).pathname)});
   await desk.goto('/app');
   const open=()=>desk.locator('header.topbar').getByRole('button',{name:'+ Cash expense',exact:true}).click();
   await open();
   const entry=desk.getByRole('form',{name:'Cash expense',exact:true});
   await expect(entry).toBeVisible();
   await expect(entry).not.toContainText('P&L');
   await expect(desk.getByText(desc,{exact:false})).toHaveCount(0);
   await expect(desk.getByRole('heading',{name:'Saved expenses'})).toHaveCount(0);
   await entry.getByLabel('Amount MXN').fill('5000.01');
   await expect(entry.getByText(/Maximum MX/)).toBeVisible();
   await entry.getByLabel('Amount MXN').fill('1000');
   await entry.getByLabel('Cash source').selectOption('RECEPTION_DRAWER');
   await entry.getByLabel('Description').fill(staffDesc);
   await entry.getByLabel('Expense category').selectOption('Operations / Cleaning Housekeeping / Cleaning Supplies');
   await entry.getByLabel('Purchase type').selectOption('PNL_COST');
   const photo=await sharp({create:{width:25,height:25,channels:3,background:'#262622'}}).jpeg().toBuffer();
   await entry.getByLabel('Receipt photo').setInputFiles({name:'desk.jpg',mimeType:'image/jpeg',buffer:photo});
   await entry.getByRole('button',{name:'Review amount'}).click();
   await entry.getByLabel('Re-enter amount').fill('1000');
   await entry.getByRole('button',{name:'Post MX$1,000.00',exact:true}).click();
   const dialog=desk.getByRole('dialog',{name:'Cash expense'});
   await expect(dialog.getByText('Cash expense saved')).toBeVisible();
   const code=(await dialog.innerText()).match(/EXP-[a-f0-9]{24}/)?.[0];
   expect(code).toBeTruthy();
   await desk.reload();await open();
   await expect(dialog).toContainText(code);
   await expect(dialog).not.toContainText(desc);
   expect(moneyReads.filter(path=>path.startsWith('/api/money/expenses')||path==='/api/money/cash')).toEqual([]);
   const status=await desk.evaluate(async id=>Promise.all(['/api/money/expenses','/api/money/cash?expenseId='+id].map(async url=>(await fetch(url)).status)),code);
   expect(status).toEqual([403,403]);
  }finally{await staff.close()}
  await page.goto('/operations/money?tab=expenses');
  const deskRow=page.locator('tr').filter({hasText:staffDesc});
  await expect(deskRow).toHaveCount(1);await expect(deskRow).toContainText('Reception drawer');
  await expect(deskRow.getByRole('link',{name:'View receipt'})).toBeVisible();
  await page.goto('/operations/money?tab=pnl');
  await expect(costs).toContainText('2,250.75');
 }finally{
  if(before)db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)').run(before.scope,before.revision,before.state_json,before.updated_at,before.updated_by);
  else db.prepare('DELETE FROM shared_documents WHERE scope=?').run(scope);
  db.close();
 }
});
