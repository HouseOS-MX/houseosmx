import {test,expect} from "@playwright/test";
test('Front Desk temporarily omits Closing reconciliation without loading its source',async({page,baseURL})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBeTruthy();
 const token=(login.headers()['set-cookie']||'').match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 let requests=0,writes=0;
 await page.route('**/api/front-desk/closing',route=>{requests++;if(route.request().method()==='POST')writes++;return route.fulfill({status:503,json:{ok:false,code:'CLOUDBEDS_RATE_LIMITED',error:'Synthetic source rate-limited; no closing accepted.'}});});
 await page.goto('/app');
 const closing=page.getByRole('region',{name:'Front Desk closing reconciliation'});
 const check=async()=>{await expect(page.getByRole('heading',{name:'Front Desk',exact:true})).toBeVisible();await expect(page.locator('[title^="House revision "]')).toHaveAttribute('title',/House revision [1-9]\d*/);await expect(closing).toHaveCount(0);await expect(page.getByRole('button',{name:'Submit closing',exact:true})).toHaveCount(0);};
 await check();await page.reload();await check();expect(requests).toBe(0);expect(writes).toBe(0);
});
