import {test,expect} from '@playwright/test';

test('retained no-show source context stays distinct from live absence after refresh',async({page})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 const row={id:'BROWSER-ONLY-RETAINED-NOSHOW',guest:'Synthetic retained case',category:'No-show',detail:'Original detection retained',severity:'medium',status:'OPEN',guestOwner:'Front Desk',opsOwner:'Front Desk',noShow:{detectionKind:'OVERDUE_NON_ARRIVAL',sourceStatus:'checked_in',lastObservedAt:'2026-09-16T14:40:59.534Z'}};
 let writes=0;const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/api/guest-care',route=>{if(route.request().method()!=='GET')writes++;return route.fulfill({json:{ok:true,cases:[row],queue:[{sourceRef:row.id,treatment:'ACTIVE',reason:'Synthetic retained obligation'}]}});});
 await page.goto('/operations/guest-care');
 const context=page.locator('[data-no-show-source-context]');
 await expect(context).toContainText('Overdue arrival — review required');
 await expect(context).toContainText('Recorded Cloudbeds status: Checked in');
 await expect(context.locator('time')).toHaveAttribute('datetime',row.noShow.lastObservedAt);
 await expect(context).toContainText('Current synchronization is not confirmed');
 await page.reload();await expect(context).toContainText('Checked in');
 await page.setViewportSize({width:390,height:844});
 await expect(context).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(writes).toBe(0);expect(errors).toEqual([]);
});
