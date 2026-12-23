import {test,expect} from '@playwright/test';
import {overviewFixture} from './overview-fixture.mjs';

// Synthetic current projection. The canonical membership/assignment pipeline is
// exercised in nationality-current-population.test.ts; this checks both views.
test.use({hasTouch:true});
for(const viewport of [{width:1280,height:900},{width:1024,height:768},{width:390,height:844}]){
 test(`Nationality Report and Overview reconcile current countries after reload at ${viewport.width}px`,async({page})=>{
  await page.setViewportSize(viewport);await page.clock.setFixedTime(new Date('2026-10-03T23:01:00Z'));
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
  const countries=[{code:'US',name:'United States',count:50},{code:'GB',name:'United Kingdom',count:38}];
  const context={countries,totalGuests:98,representedGuests:88,unknownGuests:10,uniqueCountries:2,fromExplicitNationality:38,fromResidenceFallback:50};
  const report={metadata:{reportType:'NATIONALITY',property:{id:'8335835769864192',name:'Apapacho'},operatingDate:'2026-10-03',generatedAt:'2026-10-03T23:00:00Z',sourceTimestamp:'2026-10-03T23:00:00Z',sourceConfirmedAt:'2026-10-03T23:00:00Z',sourceRevision:1,sourceStatus:'LIVE',populationCompleteness:'COMPLETE',enumeratedGuests:98,limitation:null},summary:{totalGuests:98,representedGuests:88,unresolvedGuests:10,coveragePct:88/98*100,uniqueCountries:2},countries:countries.map(row=>({...row,percentOfRepresented:row.count/88*100}))};
  await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:overviewFixture('2026-10-03',report.metadata.sourceTimestamp,{countries:{state:'CURRENT',asOf:report.metadata.sourceTimestamp,source:'Synthetic saved country projection',data:context}})}));
  await page.route('**/api/reports/nationality*',route=>route.fulfill({json:{ok:true,report}}));
  await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,date:'2026-10-03',birthdays:[],upcomingBirthdays:[],guestCountriesRepresented:context,nationalityConfirmedAt:report.metadata.sourceConfirmedAt}}));
  const checkReport=async()=>{
   await page.getByRole('combobox',{name:'Report type',exact:true}).selectOption('NATIONALITY');
   const body=page.locator('[data-nationality-report]');
   await body.getByText('Country details',{exact:true}).click();
   await expect(body.getByRole('row',{name:/United States/})).toContainText('50');
   await expect(body.getByRole('row',{name:/United Kingdom/})).toContainText('38');
   const counts=await body.locator('tbody tr td:nth-child(2)').allTextContents();
   expect(counts.map(Number)).toEqual([50,38,10]);expect(counts.reduce((sum,value)=>sum+Number(value),0)).toBe(98);
   expect(await body.getByRole('definition').allTextContents()).toEqual(['88 / 98','2','10']);await expect(body).toContainText('Coverage 89.8%');
  };
  await page.goto('/tools/reports');await checkReport();await page.reload();await checkReport();
  if(viewport.width===1280)await page.screenshot({path:test.info().outputPath('nationality-report.png')});
  await page.goto('/operations/overview');
  const makeup=page.locator('section.card').filter({has:page.getByRole('heading',{name:'House makeup · countries represented',exact:true})});
  const checkOverview=async()=>{
   await expect(makeup.locator('dl[aria-label="House country context totals"] dd')).toHaveText(['88 / 98','2','10']);
   await expect(makeup.locator('.cardhead span')).toHaveCount(0);
   await expect(page.getByText(/House command · live context|Saved operational sources loaded/i)).toHaveCount(0);
   // Country numbers/freshness are immediate; geometry intentionally waits for
   // the viewport or exploration. Never use SVG tooltip text as the data gate.
   await expect(makeup.locator('[data-country-count]')).toHaveText(['50','38']);
   await expect(makeup.locator('aside').getByRole('button',{name:'United States: 50 guests',exact:true})).toBeAttached();
   await expect(makeup.locator('aside').getByRole('button',{name:'United Kingdom: 38 guests',exact:true})).toBeAttached();
   await expect(makeup.locator('[data-world-guest-map]')).toHaveAttribute('data-source-state','CURRENT');
   await expect(makeup).toContainText(/Current guest context.*03 Oct.*17:00/);
  };
  await checkOverview();
  const uk=makeup.locator('aside [data-country-row="GB"]'),us=makeup.locator('aside [data-country-row="US"]');
  const label=makeup.locator('svg [data-callout-kind]');
  const checkLabel=async(name,count)=>{
   await expect(label).toHaveCount(1);await expect(label).toBeVisible();
   // A vertical SVG leader has zero bounding-box width even with a visible stroke.
   const leader=label.locator('path');
   await expect(leader).toHaveCount(1);
   expect(await leader.evaluate(path=>{
    const css=getComputedStyle(path);
    return path.getTotalLength()>0&&css.stroke!=='none'&&parseFloat(css.strokeWidth)>0&&css.display!=='none'&&css.visibility==='visible';
   })).toBe(true);
   await expect(label.locator('[data-callout-name]')).toHaveText(name);
   await expect(label.locator('[data-callout-count]')).toHaveText(count);
  };
  await uk.focus();
  const shape=makeup.locator('svg [data-map-country="GB"]');
  await expect(shape).toBeAttached();
  await us.hover();await expect(label).toHaveCount(0);
  await uk.focus();
  await page.keyboard.press('Enter');
  await expect(makeup.locator('svg [data-map-country="GB"]')).toHaveAttribute('aria-pressed','true');
  await expect(makeup).toContainText('38 guests');
  await checkLabel('United Kingdom','38');
  await us.tap();await checkLabel('United States','50');
  await us.tap();await expect(label).toHaveCount(0);
  await shape.focus();await expect(label).toHaveCount(0);
  await shape.press('Space');await checkLabel('United Kingdom','38');
  await page.keyboard.press('Escape');await expect(label).toHaveCount(0);
  await uk.tap();await checkLabel('United Kingdom','38');
  await page.reload();await checkOverview();await uk.focus();await expect(shape).toBeAttached();await expect(label).toHaveCount(0);
  if(viewport.width===1280){await makeup.scrollIntoViewIfNeeded();await page.screenshot({path:test.info().outputPath('nationality-overview.png')});}
 });
}
