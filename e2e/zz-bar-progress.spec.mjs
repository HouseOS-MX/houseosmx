import {test,expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

test('Bar progress keeps pace, sales, and goal aligned after refresh on a narrow screen',async({page,baseURL})=>{
  await signInGuestPanelPreview(page,baseURL);
  const date='2026-12-21',asOf='2026-12-22T02:58:00Z',revenue=7550;
  let share=.45;
  await page.route('**/api/integrations/parrot/today*',route=>route.fulfill({json:{
    ok:true,date,source:'parrot',asOf,freshness:'LIVE',stores:[],hourly:[],topItems:[],coverage:{},
    summary:{revenue,grossSales:revenue,discounts:0,finishedOrders:68,customers:65,itemsSold:121,averageOrder:111}
  }}));
  await page.route('**/api/integrations/parrot/week*',route=>route.fulfill({json:{
    ok:true,asOf,source:'parrot',freshness:'LIVE',comparison:{},coverage:{},
    week:{weekNumber:52,weekYear:2026,monday:date,sunday:'2026-12-27',label:'Dec 21–27'},
    summary:{revenue,orders:68,averageOrder:111,closedRevenue:0,closedDays:0,closedDaysAvailable:0,
      elapsedDays:1,availableElapsedDays:1,samePointLastWeekRevenue:5000,vsSamePointLastWeekPct:51,lastFullWeekRevenue:94675},
    paceModel:{sampleDays:28,firstDate:'2026-11-23',lastDate:'2026-12-20',
      bands:Array.from({length:24},(_,hour)=>({hour,medianShare:share,lowerQuartileShare:share*.8}))},
    days:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day,i)=>({
      day,date:'2026-12-'+(21+i),status:i?'FUTURE':'LIVE',sourceStatus:i?'':'Live Parrot intraday data',
      revenue:i?null:revenue,orders:68,itemsSold:121,previousRevenue:i?null:5000,previousVsPct:i?null:51
    }))
  }}));
  await page.goto('/operations/bar');
  const bar=page.getByRole('progressbar',{name:"Today's bar sales toward goal"});
  await expect(bar).toHaveAttribute('aria-valuetext','50.3% of MX$15,000');
  await expect(bar.locator('div')).toHaveCSS('background-color','rgb(16, 132, 90)');
  share=.60;
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await expect(bar).toHaveAttribute('aria-valuetext','50.3% of MX$15,000');
  await expect(bar.locator('div')).toHaveCSS('background-color','rgb(255, 90, 44)');
  const row=page.getByText('Today · '+date,{exact:true}).locator('../..');
  await expect(row).toContainText('MX$7,550');
  await expect(row).toContainText('MX$15,000');
  expect(await bar.evaluate(el=>el.firstElementChild.getBoundingClientRect().width/el.getBoundingClientRect().width)).toBeCloseTo(.503,2);
  expect(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});
