import {expect} from '@playwright/test';

export async function loginSyntheticOwner({page,baseURL}){
  expect(new URL(baseURL).origin).toBe('http://127.0.0.1:' + (process.env.HOUSEOS_REHEARSAL_PORT || '3000'));
  let r=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Owner',pin:'2468'}});
  if(r.status()===409)r=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(r.ok()).toBe(true);
  const token=r.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token).toBeTruthy();
  await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
}
