import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';

test('daily DOB capture in Reports is retrievable by date and restricted to guest reporting',async({page,browser,baseURL})=>{
 const file=process.env.HOUSEOS_E2E_SEEDED_DB;
 if(!file||!basename(dirname(file)).startsWith('houseos-e2e-')||new URL(baseURL).hostname!=='127.0.0.1')throw Error('Local test storage required');
 const property='8335835769864192',date='2025-03-10',scope='canonical:'+property+':guest-dob-birthdays-'+date+'-v1';
 const audit='cloudbeds-checkin-audit-v1',brief='daily-house-brief:'+date;
 const session=async(context,response)=>{
  expect(response.ok()).toBe(true);
  const token=response.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token).toBeTruthy();await context.addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 };
 let auth=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic report owner',pin:'2468'}});
 if(auth.status()===409)auth=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 await session(page.context(),auth);
 const db=new DatabaseSync(file);
 const insert=db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?)');
 const backup=[scope,audit,brief].map(key=>db.prepare('SELECT * FROM shared_documents WHERE scope=?').get(key));
 const person={guestID:'dob1',reservationID:'R',guestName:'Synthetic private name',birthDate:'1999-01-01',status:'checked_in'};
 const stamp=date+'T22:00:00Z';
 try{
  const dobCoverage={populationAsOf:date+'T13:00:00Z',populationAvailable:true,populationComplete:true,
   sourceStatus:'COMPLETE',dobCoverageStatus:'AVAILABLE',expectedGuests:4,dobKnown:3,dobUnknown:1,
   dobIdentifiedMissing:1,dobUnresolved:0,coveragePct:75,privateData:person};
  insert.run(brief,JSON.stringify({version:1,date,data:{today:{property:{id:property}},guests:{date,guestDataCoverage:{dobCoverage}}}}),stamp,'Synthetic');
  insert.run(audit,JSON.stringify({events:{R:{reservationID:'R',propertyID:property,checkedInAt:stamp}}}),stamp,'Synthetic');
  insert.run(scope,JSON.stringify({schemaVersion:1,date,roster:{observedAt:stamp,quality:{status:'COMPLETE'},guests:[person,{...person,guestID:'dob2',birthDate:null}],evidence:{'g:dob2':'DOB_ABSENT_CONFIRMED'}}}),stamp,'Synthetic');
  await page.goto('/tools/reports');
  await page.getByLabel('Report type').selectOption('DAILY_DOB');
  await page.getByLabel('From',{exact:true}).fill(date);
  await page.getByLabel('To',{exact:true}).fill(date);
  await page.getByRole('button',{name:'Load report'}).click();
  const result=p=>p.getByRole('row').filter({hasText:'50.0%'}).filter({hasText:'75.0%'});
  await expect(result(page)).toContainText('Mon, Mar 10');
  await expect(result(page)).toContainText('Daily Brief · 07:00');
  await expect(result(page)).toContainText('Roster · 16:00');
  const url=page.url();
  await page.reload();await expect(result(page)).toBeVisible();
  for(const width of [1024,390]){
   await page.setViewportSize({width,height:820});
   await expect(result(page)).toBeVisible();
   expect(await result(page).evaluate(row=>row.cells[1].offsetTop===row.cells[2].offsetTop&&row.getBoundingClientRect().right<=window.innerWidth)).toBe(true);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  }
  for(const allowed of [true,false]){
   const code=(await (await page.request.get('/api/auth/users')).json()).nextUserCode;
   const created=await page.request.post('/api/auth/users',{data:{displayName:'DOB test '+code,userCode:code,pin:'7755',role:'General Manager',permissions:allowed?['TOOLS_REPORTS','REPORT_GUEST_VIEW']:['TOOLS_REPORTS'],properties:[property]}});
   expect(created.ok()).toBe(true);
   const other=await browser.newContext({baseURL});
   try{
    await session(other,await other.request.post('/api/auth/login',{data:{userCode:code,pin:'7755'}}));
    const reply=await other.request.get('/api/reports/daily-dob?from='+date+'&to='+date);
    expect(reply.status()).toBe(allowed?200:403);
    expect(await reply.text()).not.toMatch(/Synthetic private name|1999-01-01|guestID|reservationID/);
    const screen=await other.newPage();await screen.goto(url);
    if(allowed)await expect(result(screen)).toBeVisible();
    else await expect(screen.getByText('Guest reporting access is required.')).toBeVisible();
   }finally{await other.close();}
  }
  await page.getByLabel('Report type').selectOption('DAILY_HOUSE');
  await expect(page.getByLabel('Report type')).toHaveValue('DAILY_HOUSE');
 }finally{
  for(const [i,key] of [scope,audit,brief].entries()){
   const prev=backup[i];
   if(prev)db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)').run(key,prev.revision,prev.state_json,prev.updated_at,prev.updated_by);
   else db.prepare('DELETE FROM shared_documents WHERE scope=?').run(key);
  }
  db.close();
 }
});
