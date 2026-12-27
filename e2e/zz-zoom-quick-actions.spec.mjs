import {test,expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

test('Quick actions remain visible and usable as the House OS header narrows',async({page,baseURL})=>{
  await signInGuestPanelPreview(page,baseURL,'Owner');
  await page.goto('/app');
  const bar=page.locator('header.topbar');
  const actions=bar.locator('.topactions');
  const payment=actions.getByRole('button',{name:'+ Payment',exact:true});
  await expect(payment).toBeVisible();
  const search=actions.getByRole('button',{name:'Search',exact:true});
  await expect(search).toBeVisible();
  await expect(search).toHaveText('');
  await expect(actions.getByRole('button',{name:'Tools',exact:true})).toHaveCount(0);
  await expect(page.locator('.sidebar a[href="/tools"]')).toHaveCount(1);
  const sync=bar.locator('.house-sync');
  await expect(sync).toHaveText('SYNCED');
  await expect(sync).toBeHidden();
  const labels=await actions.locator('button').allTextContents();
  expect(labels).toEqual(expect.arrayContaining(['+ Cash expense','+ Payment','+ Maintenance','+ Request','+ Guest issue','+ Exception']));
  for(const width of [1600,1280,1201,1200,1150,1024,834,820,781,780,768,640,390,320]){
    await page.setViewportSize({width,height:850});
    const hidden=await bar.evaluate(el=>{
      const header=el.getBoundingClientRect();
      return [...el.querySelectorAll('.topactions > *')].filter(item=>{
        const r=item.getBoundingClientRect();
        const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return !r.width||!r.height||r.left<0||r.right>document.documentElement.clientWidth+0.5||
          r.top<header.top||r.bottom>header.bottom+0.5||!item.contains(hit);
      }).map(item=>item.textContent);
    });
    expect(hidden,'Hidden or obstructed at '+width+'px').toEqual([]);
  }
  await search.click();
  await expect(page.locator('.action-drawer input')).toBeFocused();
  await page.locator('.action-drawer input').fill('schedule');
  await expect(page.locator('.search-results')).toContainText('Schedule');
  await page.locator('.drawerhead .close').click();
  await payment.click();
  await expect(page.getByRole('heading',{name:'Payment request',exact:true}).first()).toBeVisible();
  await page.locator('.drawerhead .close').click();
  await page.reload();
  await expect(payment).toBeVisible();
  await actions.getByRole('button',{name:'+ Maintenance',exact:true}).click();
  await expect(page).toHaveURL(/\/tools\/maintenance/);
  await expect(payment).toBeVisible();
});

test.describe('Phone navigation',()=>{
  test.use({viewport:{width:393,height:852},hasTouch:true,isMobile:true});
  test('Quick menu scrolls away while bottom navigation stays reachable',async({page,baseURL})=>{
    await signInGuestPanelPreview(page,baseURL,'Owner');
    await page.goto('/app');
    const bar=page.locator('header.topbar');
    const nav=page.locator('.mobile-bottom-nav');
    const maintenance=bar.getByRole('button',{name:'+ Maintenance',exact:true});
    await expect(maintenance).toBeInViewport();
    await expect(nav).toBeInViewport();
    await expect(page.getByRole('heading',{name:'Beds awaiting verification',exact:true})).toBeVisible();
    const mode=page.locator('[aria-label^="House OS "][aria-label$=" mode"]');
    await expect(mode).toBeInViewport();
    await expect(nav.getByRole('button')).toHaveCount(5);
    const checkNav=async()=>{
      const buttons=await nav.locator('button').evaluateAll(nodes=>nodes.filter(button=>{
        const r=button.getBoundingClientRect();
        return [0.35,0.75].some(f=>!button.contains(document.elementFromPoint(r.left+r.width/2,r.top+f*r.height)));
      }).map(button=>button.innerText));
      expect(buttons,'Bottom navigation covered').toEqual([]);
    };
    await checkNav();
    await page.evaluate(()=>window.scrollTo(0,window.innerHeight));
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(0);
    await expect(bar).not.toBeInViewport();
    await expect(mode).not.toBeInViewport();
    await checkNav();
    await expect(nav).toBeInViewport();
    await page.evaluate(()=>window.scrollTo(0,0));
    await expect(maintenance).toBeInViewport();
    await maintenance.tap();
    await expect(page).toHaveURL(/\/tools\/maintenance/);
    await expect(bar).toHaveCSS('position','relative');
    await page.setViewportSize({width:1280,height:850});
    await expect(bar).toHaveCSS('position','sticky');
    await expect(mode).toHaveCSS('position','fixed');
  });
});

test('House sync warning appears offline and clears after recovery',async({page,baseURL})=>{
  await signInGuestPanelPreview(page,baseURL,'Owner');
  const house=/\/api\/shared\/house(?:\?|$)/;
  await page.route(house,route=>route.fulfill({status:503,json:{error:'Synthetic outage'}}));
  await page.goto('/app');
  const sync=page.locator('header.topbar .house-sync');
  await expect(sync).toHaveText('OFFLINE');
  await expect(sync).toBeVisible();
  await page.unroute(house);
  await page.reload();
  await expect(sync).toHaveText('SYNCED');
  await expect(sync).toBeHidden();
});
