import {test,expect} from '@playwright/test';
import {measureBrowserStep} from './measure-browser-step.mjs';

test('maintenance assignment reports rejection and persists a deliberate retry at mobile width',async({page})=>{
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
  await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
  const read=async()=>{const r=await page.request.get('/api/shared/tools');expect(r.ok()).toBe(true);return r.json()};
  await page.goto('/tools/maintenance');await expect.poll(async()=>Boolean((await read()).state)).toBe(true);
  const before=await read();const person=before.state.people.find(x=>x.active);expect(person).toBeTruthy();
  const id='MT-E2E-ASSIGNMENT-FEEDBACK';
  const fixture={id,title:'SYNTHETIC assignment feedback',area:'Synthetic',owner:'Maintenance',detail:'Local acceptance fixture',severity:'NORMAL',status:'OPEN',reportedAt:'Now',due:'Today',evidence:[]};
  const seeded=await page.request.put('/api/shared/tools',{data:{expectedRevision:before.revision,state:{...before.state,maintenanceTickets:[...before.state.maintenanceTickets,fixture]}}});expect(seeded.ok(),`seed status ${seeded.status()}: ${await seeded.text()}`).toBe(true);
  try{
    await page.setViewportSize({width:1440,height:900});await page.reload();
    const row=page.locator('details.maintenance-row').filter({hasText:id});
    const summary=row.locator(':scope > summary');
    const status=summary.locator('.tool-status');
    const picker=row.getByLabel('Assign to',{exact:true});
    const goal=row.getByLabel('Required outcome',{exact:false});
    const openTicket=async expected=>{
      await expect(row).toBeVisible();
      await expect(row).toHaveJSProperty('open',false);
      await expect(status).toHaveText(expected);
      await expect(picker).toBeHidden();
      await summary.click();
      await expect(row).toHaveJSProperty('open',true);
    };
    const checkPicker=async()=>{
      await expect(picker).toBeVisible();
      await expect(goal).toBeVisible();
      await expect(goal).toHaveJSProperty('tagName','TEXTAREA');
      await expect.poll(async()=>Math.abs(await picker.evaluate(el=>el.getBoundingClientRect().height)-44),
        {message:'Assign to should be 44px tall next to the real outcome textarea at '+page.viewportSize().width+'px'}).toBeLessThanOrEqual(1);
    };
    await openTicket('Unassigned');
    await expect(row.getByRole('button',{name:/diagnosing|accept work/i})).toHaveCount(0);
    await expect.poll(async()=>(await read()).state.maintenanceTickets.find(x=>x.id===id).status).toBe('OPEN');
    await checkPicker();
    await page.setViewportSize({width:390,height:844});await checkPicker();
    await picker.selectOption(person.id);await row.getByPlaceholder('Required outcome — what must be true?').fill('Synthetic repair verified');await row.getByPlaceholder('Due commitment').fill('Tomorrow');
    expect(await row.getByRole('button',{name:'Assign',exact:true}).evaluate(el=>el.getBoundingClientRect().right<=innerWidth)).toBe(true);
    let writes=0;await page.route('**/api/shared/tools',async route=>{if(route.request().method()==='PUT'){writes++;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Synthetic provider unavailable'})})}else await route.continue()});
    await row.getByRole('button',{name:'Assign',exact:true}).click();await expect(row.getByRole('alert')).toBeVisible();await expect(row.getByRole('status').filter({hasText:'Assignment saved.'})).toHaveCount(0);expect(writes).toBe(1);
    expect((await read()).state.maintenanceTickets.find(x=>x.id===id).status).toBe('OPEN');
    await page.unroute('**/api/shared/tools');
    await measureBrowserStep('Maintenance assignment to saved feedback',async()=>{
      await row.getByRole('button',{name:'Assign',exact:true}).click();
      await expect(row.getByRole('status').filter({hasText:'Assignment saved.'})).toHaveText('Assignment saved.');
    });
    await measureBrowserStep('Maintenance reopen to saved assignment visible',async()=>{
      await page.reload({waitUntil:'domcontentloaded'});
      await openTicket('Assigned');
      await expect(row).toContainText('Synthetic repair verified');
      await expect(row).toContainText(person.name);
      await expect(row.getByRole('button',{name:/accept work|diagnosing/i})).toHaveCount(0);
    });
    await expect(picker).toBeHidden();
    await row.locator('details > summary').filter({hasText:'Edit assignment'}).click();
    await checkPicker();
    await expect(goal).toHaveValue('Synthetic repair verified');
    await goal.fill('');
    await row.getByRole('button',{name:'Restore saved outcome'}).click();
    await expect(goal).toHaveValue('Synthetic repair verified');
    await row.getByLabel(/Completion notes/).fill('Synthetic test completed and checked');
    await row.getByRole('button',{name:'Add evidence'}).click();
    await expect(row.getByText('Evidence saved.')).toBeVisible();
    await row.getByRole('button',{name:'Mark completed'}).click();
    await expect(row.getByText('Completed. Awaiting independent verification.')).toBeVisible();
    await expect(status).toHaveText('Needs verification');
    await page.reload();
    await openTicket('Needs verification');
    await expect(row).toContainText('Synthetic test completed and checked');
    await expect(row).toContainText('Synthetic repair verified');
    const saved=(await read()).state.maintenanceTickets.filter(x=>x.id===id);expect(saved).toHaveLength(1);expect(saved[0].assignedPersonId).toBe(person.id);
  }finally{
    await page.unroute('**/api/shared/tools'); // Runner uses a fresh disposable local SQLite database; never delete canonical history through the API.
  }
});
