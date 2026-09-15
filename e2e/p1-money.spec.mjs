import {test,expect} from "./test-fixture.mjs";
async function owner(page){
 let r=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(r.status()===409)r=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(r.ok()).toBeTruthy();const token=(r.headers()['set-cookie']||'').match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
}
const fixture={id:'SYNTHETIC-MONEY-UI',vendor:'Synthetic Money UI',purpose:'No purchase',amount:1,owner:'Synthetic',due:'2026-09-07',status:'PAID'};
for(const status of [403,409,503])test(`Money ${status} never renders optimistic VERIFIED and reloads canonical truth`,async({page})=>{
 await owner(page);let reads=0,posts=0,release;const wait=new Promise(r=>{release=r});
 await page.route('**/api/money/payments',async route=>{
  if(route.request().method()==='GET'){reads++;return route.fulfill({json:{ok:true,revision:7,payments:[fixture]}})}
  posts++;await wait;return route.fulfill({status,json:{ok:false,error:`Synthetic ${status}: nothing saved.`}});
 });
 await page.goto('/operations/money');const row=page.locator('.row').filter({hasText:fixture.id});await expect(row.getByText('PAID',{exact:true})).toBeVisible();
 await row.locator('summary').click();await row.getByRole('button',{name:'Review verification',exact:true}).click();await row.getByRole('checkbox').check();await row.getByRole('button',{name:'Confirm verification',exact:true}).click();await expect.poll(()=>posts).toBe(1);
 await expect(row.getByText('PAID',{exact:true})).toBeVisible();await expect(row.getByText('VERIFIED',{exact:true})).toHaveCount(0);
 release();await expect(page.getByRole('alert').filter({hasText:`Synthetic ${status}`})).toBeVisible();await expect.poll(()=>reads).toBe(2);
 await expect(row.getByText('PAID',{exact:true})).toBeVisible();await page.reload();await expect(row.getByText('PAID',{exact:true})).toBeVisible();
});
test('Money request uses real form and only shows canonical REQUESTED success',async({page})=>{
 await owner(page);let payments=[],body;
 await page.route('**/api/money/payments',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{ok:true,revision:7,payments}});
  body=route.request().postDataJSON();const payment={...fixture,...body,id:'SYNTHETIC-REQUEST-UI',status:'REQUESTED'};payments=[payment];return route.fulfill({json:{ok:true,revision:8,payments,payment}});
 });
 await page.goto('/operations/money');await page.getByRole('button',{name:'+ Payment request',exact:true}).click();
 const form=page.getByRole('form',{name:'Payment request form'});await expect(form).toBeVisible();
 await form.getByLabel('Vendor / payee').fill('Synthetic requester');await form.getByLabel('Amount MXN').fill('1');await form.getByLabel('Due date').fill('2026-09-07');await form.getByLabel('Purpose',{exact:true}).fill('Synthetic only');await form.getByLabel('Category level 1').selectOption('Operations');await form.getByLabel('Category level 2').selectOption('Cleaning Housekeeping');await form.getByLabel('Category level 3').selectOption('Cleaning Supplies');await form.getByRole('button',{name:'Create request',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'REQUESTED saved to shared payments'})).toBeVisible();expect(body).toMatchObject({action:'CREATE',amount:1,expectedRevision:7,category:{level1:'Operations',level2:'Cleaning Housekeeping',level3:'Cleaning Supplies'}});expect(body).not.toHaveProperty('status');expect(body).not.toHaveProperty('owner');
 await expect(page.getByRole('status').filter({hasText:'found in canonical Payments'})).toBeVisible();await expect(page.locator('.row').filter({hasText:'SYNTHETIC-REQUEST-UI'})).toContainText('Cleaning Supplies');await expect(page.locator('.row').filter({hasText:'SYNTHETIC-REQUEST-UI'})).toContainText('REQUESTED');await page.reload();await expect(page.locator('.row').filter({hasText:'SYNTHETIC-REQUEST-UI'})).toContainText('REQUESTED');
});

test('Quick Payment request routes to highlighted canonical Payments at laptop height',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await owner(page);let payments=[];
 await page.route('**/api/money/payments',async route=>{if(route.request().method()==='GET')return route.fulfill({json:{ok:true,revision:7,payments}});const body=route.request().postDataJSON();const payment={...fixture,...body,id:'SYNTHETIC-QUICK-REQUEST',status:'REQUESTED'};payments=[payment];return route.fulfill({json:{ok:true,revision:8,payments,payment}})});
 await page.goto('/operations/money');await page.getByRole('button',{name:'+ Payment',exact:true}).click();const form=page.getByRole('form',{name:'Payment request form'});await form.getByLabel('Vendor / payee').fill('Synthetic quick request');await form.getByLabel('Amount MXN').fill('1');await form.getByLabel('Due date').fill('2026-09-10');await form.getByLabel('Purpose',{exact:true}).fill('Synthetic only');await form.getByRole('button',{name:'Create request',exact:true}).click();
 await expect(page).toHaveURL(/tab=payments&request=SYNTHETIC-QUICK-REQUEST/);await expect(page.getByRole('status').filter({hasText:'found in canonical Payments'})).toBeVisible();await page.reload();await expect(page.locator('.row').filter({hasText:'SYNTHETIC-QUICK-REQUEST'})).toContainText('REQUESTED');
});
