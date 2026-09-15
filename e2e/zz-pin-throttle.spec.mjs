import {test,expect} from "./test-fixture.mjs";

test("PIN throttle remains enabled within a browser scenario and reports recovery guidance",async({page})=>{
 const bootstrap=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 expect([200,409]).toContain(bootstrap.status());
 await page.context().clearCookies();
 for(let i=0;i<5;i++)expect((await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'0000'}})).status()).toBe(401);
 await page.goto('/operations/overview');
 await page.getByPlaceholder('00',{exact:true}).fill('01');
 for(const digit of ['2','4','6','8'])await page.getByRole('button',{name:digit,exact:true}).click();
 await page.getByRole('button',{name:'ENTER',exact:true}).click();
 await expect(page.getByText('Too many sign-in attempts from this connection. Wait before trying again.',{exact:true})).toBeVisible();
 await page.reload();
 const rejected=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(rejected.status()).toBe(429);
 expect(Number(rejected.headers()['retry-after'])).toBeGreaterThan(0);
 expect((await page.request.get('/api/auth/access')).status()).toBe(401);
});
