import {test, expect} from '@playwright/test';
import {prepareDraftChecks} from './hosted-drafts.mjs';

test('named staff editors reopen their drafts after switching versions',async({context,baseURL})=>{
  test.setTimeout(300000);
  expect(new URL(baseURL).hostname).toBe('127.0.0.1');
  let login=await context.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Owner',pin:'2468'}});
  if(login.status()===409)login=await context.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token).toBeTruthy();
  await context.addCookies([{url:baseURL,name:'houseos_session',value:token,httpOnly:true,sameSite:'Lax'}]);
  await context.route("**/api/**",route=>["GET","HEAD"].includes(route.request().method())?route.continue():route.abort());
  const reopen=await prepareDraftChecks(context,'release draft','old','x-local-rehearsal-version');
  await reopen('candidate',async page=>{
    const switched=await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}});
    expect(switched.status()).toBe(204);
  });
});
