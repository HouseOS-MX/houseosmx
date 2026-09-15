import {test,expect} from "./test-fixture.mjs";
test('Closing source failure is unavailable, not connecting or ready to submit',async({page})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBeTruthy();
 const token=(login.headers()['set-cookie']||'').match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 let writes=0;
 await page.route('**/api/front-desk/closing',route=>{if(route.request().method()==='POST')writes++;return route.fulfill({status:503,json:{ok:false,code:'CLOUDBEDS_RATE_LIMITED',error:'Synthetic source rate-limited; no closing accepted.'}});});
 await page.goto('/app');
 const closing=page.getByRole('region',{name:'Front Desk closing reconciliation'});
 await expect(closing).toContainText('Synthetic source rate-limited');
 await expect(closing).toContainText('UNAVAILABLE');
 await expect(closing).not.toContainText('CONNECTING');
 await expect(closing).not.toContainText('READY TO SUBMIT');
 await expect(closing.getByRole('button',{name:'Submit closing'})).toBeDisabled();
 await expect(closing.getByLabel('Cloudbeds card payments · source truth')).toHaveValue('');
 await page.reload();await expect(closing).toContainText('UNAVAILABLE');expect(writes).toBe(0);
});
