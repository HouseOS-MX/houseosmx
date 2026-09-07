import {test,expect} from '@playwright/test';
import {independentActor,login} from './audit-actors.mjs';

test('staff reading a published roster never republishes House state',async({page})=>{
 await login(page,'01','2468');const actor=await independentActor(page,'75','E2E Roster Reader');
 try{
  let reads=0;const writes=[];
  actor.page.on('request',request=>{if(request.url().endsWith('/api/shared/house')&&request.method()==='PUT')writes.push(request.url());});
  await actor.page.route('**/api/shared/house',async route=>{if(route.request().method()!=='GET')return route.continue();const response=await route.fetch();const body=await response.json();await route.fulfill({response,json:{...body,state:{...body.state,publishedRoster:null}}});});
  await actor.page.route('**/api/shared/tools',async route=>{const response=await route.fetch();const body=await response.json();reads++;await route.fulfill({response,json:{...body,updatedAt:'2026-09-06T12:00:00Z',state:{...body.state,scheduleStatus:'PUBLISHED',scheduleAssignments:[{id:'fictional-roster-read',date:'2026-09-06',function:'Front Desk',position:'Fictional lead',person:'E2E Roster Reader',start:'08:00',end:'16:00',location:'House',status:'PUBLISHED'}]}}});});
  await actor.page.goto('/operations/rooms');await expect(actor.page.getByRole('heading',{name:'The living house',exact:true})).toBeVisible();
  await expect(actor.page.getByText('ROSTER PUBLISHED',{exact:true})).toBeVisible();await expect.poll(()=>reads).toBeGreaterThan(0);
  await expect(actor.page.locator('[title^="House revision"]')).toContainText('HOUSE SHARED');
  expect(writes).toEqual([]);
 }finally{await actor.context.close();}
});
