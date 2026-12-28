import {test,expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

const path='/tools/reports/house-scorecard',api='/api/reports/house-scorecard';
const propertyId='8335835769864192',from='2026-03-06',to='2026-03-12';
const social=[{date:'2026-02-20',house:60,peers:[60,30,30,20,20,10,5,5,null]}];
const journey={from:'2026-02-01',through:'2026-02-28',guests:40,reached:2};
const file={name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,propertyId,social,journey}))};

test('House Scorecard · authorized entry, saved-only route, dates and reporting restrictions',async({page,baseURL,browser})=>{
  await signInGuestPanelPreview(page,baseURL);
  await page.route('https://**/*',route=>route.abort());
  await page.goto('/tools/reports');
  await page.getByRole('link',{name:/House Scorecard/}).click();
  await expect(page.locator('.sc-paper')).toContainText('Incomplete');
  const first=await page.getByLabel('From',{exact:true}).inputValue();
  const last=await page.getByLabel('Through',{exact:true}).inputValue();
  expect(new Date(first).getUTCDay()).toBe(5);expect(new Date(last).getUTCDay()).toBe(4);
  await page.getByLabel('From',{exact:true}).fill(from);
  await page.getByLabel('Through',{exact:true}).fill(to);
  await page.getByRole('button',{name:'Generate',exact:true}).click();
  await expect(page.locator('.sc-paper')).toContainText(from+' – '+to);
  await page.locator('.sc-import summary').click();
  await page.locator('.sc-import input').setInputFiles(file);
  await expect(page.locator('.sc-paper')).toContainText('Local file used');
  await page.reload();
  await expect(page.locator('.sc-paper')).toContainText(from+' – '+to);
  await expect(page.locator('.sc-paper')).not.toContainText('Local file used');
  const other=await browser.newPage({baseURL});
  try{
    await signInGuestPanelPreview(other,baseURL,'Reception');
    expect((await other.request.get(api+'?from='+from+'&to='+to)).status()).toBe(403);
  }finally{await other.close()}
});

for(const width of [1440,390])test('House Scorecard · full synthetic report and supporting detail at '+width,async({page,baseURL},testInfo)=>{
  await signInGuestPanelPreview(page,baseURL);
  await page.setViewportSize({width,height:970});
  await page.route('https://**/*',route=>route.abort());
  const writes=[];
  let noReviews=false;
  await page.route('**'+api+'?*',async route=>{
    if(route.request().method()!=='GET')writes.push(route.request().method());
    const date=i=>new Date(Date.parse(from)+86400000*i).toISOString().slice(0,10);
    const mix=[{sold:91,capacity:100,revenue:27391},{sold:91,capacity:100,revenue:136591}];
    const days=Array.from({length:7},(_,i)=>({date:date(i),mix,paid:163,privateStay:{sold:91,cents:16380000},
      rooms:[91,91,301,301,91,1501,1401],net:i<2?32000:12000,drinks:90,entries:i===3||i===4?25:100,dob:{captured:8,guests:10,partial:false},
      activities:[{title:'Synthetic activity',filed:true,done:2,required:4,revenue:80,participants:20,tasks:{done:3,total:7}}],closing:true,unlinkedShifts:i===5?1:0}));
    const operations=days.map(({date,unlinkedShifts},i)=>({date,checks:{huddle:10,ready:7,hand:8,filed:true,note:'Reception confirmed the plan and reviewed promotion tasks with the activity host. '.repeat(4).slice(0,[157,217,127,282,28,130,34][i])},
      turnover:{verified:28,logged:29},brief:date+'T13:05:00Z',staff:{published:true,shifts:15,byFunction:{Bar:6,Cleaning:4,Management:1,Activities:1,'Front Desk':3},
      managers:['Avery'],closers:['Sam','Jo'],morningVolunteer:true,unlinked:unlinkedShifts,activityLabels:['Other roster label']}}));
    const previous=days.slice(0,6).map((d,i)=>({...d,date:date(i-7),net:16500}));
    const scans=days.map(d=>({...social[0],date:d.date}));
    await route.fulfill({json:{ok:true,canExport:true,report:{from,to,days:days.slice(0,6),previous,pending:days.slice(6),operations,propertyId,today:to,created:to+'T16:00:00Z',
      openSales:{date:to,amount:1300,at:to+'T15:00:00Z'},signals:{attention:1,topics:['Service']},reviews:[{date:to,count:301}],
      weeklyReviews:scans.slice(0,6).map(({date},i)=>noReviews?{date,count:0,totalTenths:0,scoresTenths:[]}:({date,count:i?1:3,totalTenths:i?80:240,scoresTenths:i?[80]:[62,78,100]})),
      independent:{journey,social:scans.slice(0,6),openBadge:scans[6]},rating:{date:to,rating:9.2,freshness:'CURRENT'},
      experience:{inspections:{met:21,total:28,dates:days.slice(2,6).map(d=>d.date)},cases:{recovery:{met:1,total:2},reopened:1,followUp:{met:0,total:0}},
        birthdays:{met:1,total:1,declined:1,pending:2,late:1}},
      complaints:{count:2,open:1,openDates:[from],otherOpen:1,unplaced:0}}}});
  });
  await page.goto(path+'?from='+from+'&to='+to);
  await expect(page.locator('.sc-hero strong').first()).toHaveText('7.9 / 10');
  await expect(page.locator('.sc-paper')).not.toContainText('complaints');
  const service=page.locator('.sc-service');
  await expect(service).toContainText('Guest Experience · unscored');
  await expect(service).toContainText('21/28 · 75.0% · 4/6 days');
  await expect(service).toContainText('2/8 · 25.0%');
  await expect(service).toContainText('None due');
  await expect(page.locator('.sc-summary')).toContainText('Guest Journeys · 5.00% vs 5% goal · 10.0/10');
  await expect(page.locator('.sc-summary')).toContainText('Game counter usage  5.0');
  await expect(page.locator('.sc-hero strong').nth(2)).toHaveText('9.0 / 10');
  await expect(page.locator('.sc-paper')).toContainText('8.00/10 from 8 reviews');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({path:testInfo.outputPath('summary.png'),fullPage:true});
  if(width===1440){
    const pdf=await page.pdf({path:testInfo.outputPath('summary.pdf'),format:'Letter',printBackground:true,preferCSSPageSize:true});
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
  }
  await page.getByRole('button',{name:'Supporting detail'}).press('Enter');
  await expect(page.locator('.sc-paper')).toHaveCount(4);
  await expect(page.locator('.sc-detail')).toContainText('2 complaints · 1 open');
  await expect(service).toContainText('1/2 · small sample');
  await expect(service).toContainText('Reopened cases');
  await expect(service).toContainText('Privacy respected · 1');
  await expect(page.locator('.sc-detail')).toContainText('Tied 1st');
  await expect(page.locator('.sc-detail')).toContainText('vs 5% goal');
  await expect(page.locator('.sc-detail')).toContainText('50% new Hostelworld reviews (8.00)');
  await expect(page.getByRole('region',{name:'New Hostelworld reviews'})).toContainText('Average / 10');
  await expect(page.getByRole('region',{name:'New Hostelworld reviews'}).getByRole('row')).toHaveCount(4);
  await expect(page.getByRole('region',{name:'New Hostelworld reviews'})).toContainText('6.2 · 7.8 · 10.0');
  await expect(page.getByRole('region',{name:'Accommodation comparison'})).toContainText('1,800.00');
  await expect(page.getByRole('region',{name:'Accommodation comparison'})).toContainText('1,638.00');
  await expect(page.getByRole('region',{name:'Accommodation comparison'})).toContainText('1,365.91');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  for(const copy of ['Other roster label','Avery','Synthetic activity','Reception confirmed','112,000','99,000','Hostelworld','Guest Journeys','Turnover'])
    await expect(page.locator('.sc-detail')).toContainText(copy);
  if(width===1440){
    const pdf=await page.pdf({path:testInfo.outputPath('detail.pdf'),format:'Letter',printBackground:true,preferCSSPageSize:true});
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(4);
  }
  await page.reload();
  await expect(page.locator('.sc-hero strong').first()).toHaveText('7.9 / 10');
  await expect(service).toContainText('21/28');
  noReviews=true;
  await page.reload();
  await expect(page.locator('.sc-hero strong').first()).toHaveText('Unconfirmed');
  await expect(page.locator('.sc-hero strong').nth(2)).toHaveText('Unconfirmed');
  await expect(page.locator('.sc-hero strong').last()).toHaveText('0 reviews');
  await expect(service).toContainText('No reviews');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(writes).toEqual([]);
});

test('House Scorecard · day eight has its own Rooms marks and the rolling journey score survives reload',async({page,baseURL})=>{
  await signInGuestPanelPreview(page,baseURL);
  await page.route('https://**/*',route=>route.abort());
  const start='2026-03-01',end='2026-03-08',today='2026-03-10';
  const days=Array.from({length:8},(_,i)=>({date:'2026-03-0'+(i+1),rooms:i===7?[98,98,400,380,98,1900,1800]:Array(7).fill(0),
    net:null,drinks:null,entries:null,dob:null,activities:null,unlinkedShifts:null,closing:null}));
  const report={from:start,to:end,propertyId,today,created:today+'T16:00:00Z',days,rating:null,complaints:null,
    independent:{social:null,journey:{from:'2026-02-08',through:'2026-03-09',guests:916,reached:22}}};
  await page.route('**'+api+'?*',route=>route.fulfill({json:{ok:true,report,canExport:true}}));
  await page.goto(path+'?from='+start+'&to='+end);
  for(const reload of [false,true]){
    if(reload)await page.reload();
    await expect(page.locator('.sc-summary')).toContainText('Guest Journeys · 2.40% vs 5% goal · 4.8/10');
    await page.getByRole('button',{name:'Supporting detail'}).click();
    const tables=page.getByRole('region',{name:'Daily bands'});
    await expect(tables).toHaveCount(2);
    await expect(tables.last()).toContainText('Sun 8');
    await expect(tables.first().locator('tbody td:last-child')).toHaveText(Array(7).fill('0.0'));
    await expect(tables.last().locator('tbody td:last-child')).toHaveText(Array(7).fill('10.0'));
  }
});
