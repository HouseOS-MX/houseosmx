import {test, expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

test('Retired bookmarks and menus respect manager and restricted staff access',async({page,baseURL})=>{
 // Keep the shared synthetic owner consistent with the normal browser suite.
 const setup=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 expect(setup.ok()||setup.status()===409).toBe(true);
 await signInGuestPanelPreview(page,baseURL);
 const old='/operations/staff-overview',personal=old+'/handover';
 const retired=page.locator('a[href="/operations/capacity"], a[href="/operations/staff-overview"]');
 await page.goto(old);
 await expect(page).toHaveURL(baseURL+'/operations/overview');
 const nav=page.getByRole('link',{name:/Your handover/i}).first();
 await expect(nav).toBeVisible();
 await expect(retired).toHaveCount(0);
 await nav.click();
 await expect(page).toHaveURL(baseURL+personal);
 await expect(page.getByRole('heading',{name:'Your handover',exact:true})).toBeVisible();
 const users=await (await page.request.get('/api/auth/users')).json();
 const userCode=users.nextUserCode;
 const created=await page.request.post('/api/auth/users',{data:{displayName:'Synthetic Cleaning '+userCode,role:'Cleaning',userCode,pin:'7755',permissions:'ROLE_DEFAULT',properties:['8335835769864192']}});
 expect(created.ok()).toBe(true);
 const login=await page.request.post('/api/auth/login',{data:{userCode,pin:'7755'}});
 expect(login.ok()).toBe(true);
 await page.context().addCookies([{name:'houseos_session',value:login.headers()['set-cookie'].match(/houseos_session=([^;]+)/)[1],url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 await page.setViewportSize({width:390,height:844});
 await page.goto(old);
 await expect(page).toHaveURL(baseURL+personal);
 await expect(page.getByRole('heading',{name:'Your handover',exact:true})).toBeVisible();
 await page.reload();
 await page.getByRole('button',{name:/More/}).last().click();
 await expect(page.getByRole('link',{name:/Your handover/}).last()).toBeVisible();
 await expect(retired).toHaveCount(0);
 await expect(page.locator('a[href="/operations/overview"]')).toHaveCount(0);
 await page.goto('/operations/capacity');
 await expect(page.getByText('Access restricted',{exact:true})).toBeVisible();
 await expect(page.getByText('Physical capacity',{exact:true})).toHaveCount(0);
});
