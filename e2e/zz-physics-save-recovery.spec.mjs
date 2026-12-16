import {test,expect} from '@playwright/test';

test('a failed proposal preserves every field through refresh and retry creates one version',async({page,baseURL})=>{
  expect(new URL(baseURL).hostname).toBe('127.0.0.1');
  let login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  if(!login.ok())login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Owner',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token).toBeTruthy();
  await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
  await page.goto('/operations/physics');
  const form=page.locator('form').filter({has:page.getByRole('button',{name:'Create draft proposition',exact:true})});
  const values={key:'PHYS-RECOVER',domain:'Reception',title:'Shift continuity',statement:'A long shift note. '.repeat(24).trim(),intendedState:'One saved record',openQuestion:'Was the whole note kept?'};
  for(const [name,value] of Object.entries(values))await form.locator('[name="'+name+'"]').fill(value);
  const route='**/api/physics/registry';
  await page.route(route,r=>r.request().method()==='POST'?r.fulfill({status:503,json:{error:'Synthetic interruption'}}):r.continue());
  await form.getByRole('button').click();
  await expect(page.getByRole('alert').filter({hasText:'Synthetic interruption'})).toBeVisible();
  await page.unroute(route);await page.reload();
  for(const [name,value] of Object.entries(values))await expect(form.locator('[name="'+name+'"]')).toHaveValue(value);
  const [saved]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/physics/registry'),form.getByRole('button').click()]);
  expect(saved.ok()).toBe(true);
  const replay=await page.request.post('/api/physics/registry',{data:saved.request().postDataJSON()});
  expect(replay.ok()).toBe(true);
  expect((await replay.json()).data.id).toBe((await saved.json()).data.id);
  await page.reload();
  const canonical=(await (await page.request.get('/api/physics/registry')).json()).data.filter(r=>r.propositionKey===values.key);
  expect(canonical).toHaveLength(1);expect(canonical[0].versions).toHaveLength(1);
  expect(canonical[0].current).toMatchObject({statement:values.statement,openQuestion:values.openQuestion,intendedState:values.intendedState});
  await expect(page.getByRole('button',{name:'Publish version 1',exact:true})).toBeVisible();

  // Read-only review of two versions, one corrected interpretation and a newer draft.
  const first={...canonical[0].current,governanceState:'PUBLISHED'};
  const current={...first,id:'v2',version:2,confidence:'EMERGING'};
  const draft={...first,id:'v3',version:3,governanceState:'DRAFT',statement:'Pending review'};
  const review={sourceTruth:{kind:'UNKNOWN'},relation:'SUPPORTS',propositionVersion:2,evidenceId:'fact'};
  const classifications=[
    {...review,id:'old',propositionVersion:1,rationale:'Previous version only'},
    {...review,id:'initial',rationale:'Original review'},
    {...review,id:'correction',supersedesClassificationId:'initial',rationale:'Corrected review',relation:'CONTRADICTS'},
  ];
  await page.route(route,r=>r.fulfill({json:{ok:true,authority:{canView:true},
    data:[{...canonical[0],current,versions:[first,current,draft],classifications}]}}));
  await page.reload();
  await expect(page.getByText('Corrected review').filter({visible:true})).toBeVisible();
  await expect(page.getByText('Original review')).toBeHidden();
  await expect(page.getByText('Previous version only')).toBeHidden();
  await expect(page.getByText('Pending review').filter({visible:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/Publish version|Create draft|Retire with reason/})).toHaveCount(0);
  await page.getByText('History · 3 versions · 3 evidence records').click();
  await expect(page.getByText('Original review')).toBeVisible();
  await expect(page.getByText('Previous version only')).toBeVisible();
});
