import {test,expect} from '@playwright/test';
import {independentActor,login} from './audit-actors.mjs';

test('audit: anonymous and read-only users cannot bypass data or administration boundaries',async({page,browser})=>{
 for(const url of ['/api/revenue/opportunities','/api/integrations/cloudbeds/today','/api/integrations/parrot/health']){
  expect((await page.request.get(url)).status(),url).toBe(401);
 }
 await login(page,'01','2468');
 const reader=await independentActor(page,'74','E2E Directory Reader',['USER_VIEW']);
 try{
  expect((await reader.page.request.post('/api/auth/users',{data:{displayName:'Unauthorized Admin',role:'Owner',pin:'1357',userCode:'75'}})).status()).toBe(403);
  expect((await reader.page.request.get('/api/revenue/opportunities')).status()).toBe(403);
  expect((await reader.page.request.get('/api/integrations/cloudbeds/today')).status()).toBe(403);
  expect((await reader.page.request.post('/api/tasks',{data:{action:'VERIFY',taskId:'anything',actor:'Owner'}})).status()).toBe(403);
  await reader.page.setViewportSize({width:390,height:844});
  await reader.page.goto('/owner');
  await expect(reader.page.getByText(/access restricted|access denied|permission required|not authorized|not have access/i).first()).toBeVisible();
  await reader.page.request.post('/api/auth/logout');
  expect((await reader.page.request.get('/api/revenue/opportunities')).status()).toBe(401);
 }finally{await reader.context.close();}
});
