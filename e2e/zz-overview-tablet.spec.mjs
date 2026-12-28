import {test,expect} from '@playwright/test';
import {overviewFixture} from './overview-fixture.mjs';

test.use({hasTouch:true,viewport:{width:820,height:1180}});
test('Overview keeps the three dashboard cards side by side on tablets and preserves menu choices',async({page})=>{
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const asOf=new Date().toISOString(),date=asOf.slice(0,10);
  const section=data=>({state:'CURRENT',source:'Synthetic layout example',date,asOf,data});
  const shifts=['Front Desk','Bar','Cleaning'].flatMap(department=>['Sam','Alex','Kai','Morgan'].map((name,i)=>({
    id:department+i,templateSlotId:department+i,function:department,position:department+' '+(i+1),person:name+' T',personId:null,
    start:'12:00',end:'19:00',date,active:false
  })));
  const previous=new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
  shifts.push(
    {id:'host',function:'Activities',position:'Host',person:'Dana L',start:'17:00',end:'20:00',date},
    {id:'overnight',function:'Night',position:'Night',person:'Chris A',start:'20:00',end:'05:00',date:previous,endDate:date},
    {id:'tonight',function:'Night',position:'Night',person:'Taylor B',start:'20:00',end:'05:00',date}
  );
  await page.route('**/api/staff-responsibilities?*',route=>route.fulfill({json:{revision:1,responsibilities:[
    ...['overall','front-desk','bar','operations'].map((key,i)=>({
      key,title:['Overall operational oversight','Front Desk responsibility','Bar responsibility','Operations'][i],
      label:['Sky D','Avery J','Nat S','Robin L'][i],personId:'test-'+key,hasPhoto:false
    })),
    {key:'house',title:'Responsible for house',label:'Jules P',personId:'test-house',hasPhoto:false},
    {key:'night',title:'Night contact',label:'Jordan C',personId:'test-contact',hasPhoto:false}
  ]}}));
  const sample=overviewFixture(date,asOf,{
    programming:section([
      {id:'a',type:'ACTIVITY',title:'Trivia',start:'20:00',end:'23:00',location:'Rooftop',owner:'Alex',readiness:'READY'},
      {id:'b',type:'EVENT',title:'Walking tour and rooftop dinner',start:'18:00',end:'20:00',location:'City centre',owner:'Sam',readiness:'READY'}
    ]),
    coverage:section({scope:'PROPERTY',scheduleStatus:'PUBLISHED',shifts,
      cleaningPositions:shifts.filter(row=>row.function==='Cleaning').map(row=>({id:row.id,name:row.position}))})
  });
  // Include yesterday’s overnight hours even if the test runs after the shift ends.
  sample.coverage.state='LAST_CONFIRMED';
  await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:sample}));
  await page.route('**/api/front-desk/announcement*',route=>route.fulfill({json:{
    desk:{text:'Welcome arrivals and share tonight’s activities',revision:1},
    bar:{text:'Rooftop dinner starts at 6 pm',revision:1},
    owner:{text:'Thank you for a great week',revision:1}
  }}));
  await page.route('**/api/operations/guest-experience-pulse?section=hostelworld',route=>route.fulfill({
    json:{ok:true,hostelworldReadState:'CURRENT',hostelworld:{rating:9.2,scale:10,reviewCount:1200,sourceStatus:'CURRENT',asOf:date},
      reviewCountChange:{state:'AVAILABLE',net:12,fromDate:date,toDate:date}}
  }));
  const items=['Activity pricing','Hot water','Room comfort','Terrace noise'].map(category=>({
    category,title:category,description:'Guest feedback awaiting review',severity:'WATCH',status:'WATCHING'
  }));
  await page.route('**/api/operations/guest-experience-pulse?section=signals',route=>route.fulfill({
    json:{ok:true,signals:{active:4,attention:2,sourceStatus:'CURRENT',items}}
  }));
  await page.route('**/api/operations/house-bar-goal',route=>route.fulfill({json:{
    ok:true,date:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(new Date()),
    asOf:new Date().toISOString(),percent:15,pace:'BEHIND'
  }}));
  await page.goto('/operations/overview');
  const slot=name=>page.locator('[data-overview-slot="'+name+'"]');
  const menu=page.getByRole('button',{name:'Open navigation',exact:true});
  const close=page.getByRole('button',{name:'Collapse navigation',exact:true});
  await expect(menu).toBeVisible();
  await expect(slot('condition').locator('.card')).toBeVisible();
  async function checkLayout(across) {
    const [a,b,c]=await Promise.all(['condition','context','programming'].map(name=>slot(name).boundingBox()));
    if(across){
      expect([b.y,c.y]).toEqual([a.y,a.y]);
      expect(a.x+a.width).toBeLessThan(b.x);
      expect(b.x+b.width).toBeLessThan(c.x);
    }else{
      expect(b.y).toBeGreaterThan(a.y);
      expect(c.y).toBeGreaterThan(b.y);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    for (const name of ['condition','context','programming']){
      expect(await slot(name).evaluate(el=>el.scrollWidth<=el.clientWidth+1),name).toBe(true);
    }
  }
  await checkLayout(true);
  await menu.click();
  await expect(close).toBeVisible();
  await checkLayout(false);
  await page.reload();
  await expect(close).toBeVisible();
  await close.click();
  await page.reload();
  await expect(menu).toBeVisible();
  await expect(slot('context').locator('.card')).toBeVisible();
  await expect(slot('signals').getByText('Activity pricing')).toBeVisible();
  const title=slot('programming').getByText('Walking tour and rooftop dinner');
  await expect(title).toBeVisible();
  await expect(slot('coverage').locator('[data-coverage-department="Bar"]')).toBeVisible();
  const coverage=slot('coverage');
  await expect(coverage.getByText('Jordan C')).toBeVisible();
  async function checkPeople(width,card=coverage){
    const phone=width<=520;
    const columns=await card.evaluate(root=>{
      const positions=selector=>Array.from(root.querySelectorAll(selector+' [role="img"]'))
        .filter(photo=>photo.getClientRects().length)
        .map(photo=>{
          const name=(photo.closest('button')||photo).nextElementSibling;
          const time=photo.closest('[data-coverage-shift]')?.querySelector('small');
          const left=el=>Math.round(el.getBoundingClientRect().left);
          if(time&&left(time)!==left(name))throw Error('Shift hours do not align with '+name.textContent);
          return [left(photo),left(name)];
        });
      const department=name=>positions('[data-coverage-department="'+name+'"]');
      return {desk:department('Front Desk'),bar:department('Bar'),activity:department('Activities'),
        night:department('Night'),maintenance:department('Maintenance'),cleaning:positions('[data-cleaning-position]')};
    });
    const {desk,bar,activity,night,maintenance,cleaning}=columns;
    expect(desk).toHaveLength(4);
    expect(new Set(desk.map(([x])=>x)).size).toBe(width<=360?1:phone?2:4);
    expect(bar).toEqual(desk);
    expect(activity).toEqual([desk[0]]);
    expect(night).toHaveLength(3);
    expect(night).toEqual(phone?[desk[0],desk[0],desk[1]]:[desk[1],desk[1],desk[2]]);
    expect(maintenance[0]).toEqual(desk[phone?0:3]);
    if(phone)expect(cleaning).toEqual(desk);
  }
  for(const width of [744,768,810,820,834,960,1024,1050,1180,1194,1366,1440,390,360]){
    await page.setViewportSize({width,height:width>=1024?820:1180});
    await checkLayout(width>=744);
    if([744,960,390].includes(width))await coverage.screenshot({path:test.info().outputPath('coverage-'+width+'.png')});
    await checkPeople(width);
    if(width>=744){
      expect(await title.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      expect(await slot('coverage').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      const bar=slot('coverage').locator('[data-coverage-department="Bar"] [data-coverage-shift]');
      const tops=await bar.evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().top));
      expect(tops).toHaveLength(4);
      expect(new Set(tops).size).toBe(1);
    }
    const [first,second]=await slot('signals').locator('ul>li').evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().top));
    expect(first===second).toBe(width>=744);
    if([820,1180].includes(width)){
      await page.screenshot({path:test.info().outputPath('overview-'+width+'.png'),clip:{x:0,y:0,width,height:Math.ceil((await slot('coverage').boundingBox()).y+(await slot('coverage').boundingBox()).height+10)},fullPage:true});
    }
  }
  await page.setViewportSize({width:820,height:1180});
  const shiftsButton=slot('coverage').getByRole('button',{name:'Shift details'});
  await shiftsButton.click();
  await expect(slot('coverage').locator('[data-shift-details=true]')).toBeVisible();
  await shiftsButton.click();
  await expect(slot('coverage').locator('[data-shift-details=false]')).toBeVisible();
  const condition=slot('condition');
  await expect(condition.locator('[data-overview-hero-pulse]')).toHaveCount(2);
  await expect(condition.locator('[data-overview-hero-pulse] summary')).toHaveCount(0);
  const bar=condition.getByRole('progressbar',{name:/Bar sales toward goal/i});
  await expect(bar).toHaveAttribute('aria-valuenow','15');
  await expect(bar.locator('[data-pace="BEHIND"]')).toBeVisible();
  const wave=await condition.locator('[data-control-wave]').boundingBox();
  const track=await bar.boundingBox();
  const instrument=await condition.locator('[data-control-instrument]').boundingBox();
  expect(track.y).toBeGreaterThan(wave.y+wave.height);
  expect(track.y+track.height).toBeLessThanOrEqual(instrument.y+instrument.height);
  await checkLayout(true);

  // The same published team should occupy the same columns on Front Desk.
  await page.goto('/app');
  const deskCoverage=page.locator('[data-house-coverage-layout]');
  await expect(deskCoverage.getByText('Jordan C')).toBeVisible();
  for(const width of [744,820,960,1024,1180,390]){
    await page.setViewportSize({width,height:1180});
    await checkPeople(width,deskCoverage);
    expect(await deskCoverage.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if(width===960)await deskCoverage.screenshot({path:test.info().outputPath('front-desk-coverage-960.png')});
  }
});

test('Today keeps birthdays together even when the adjacent cards are tall',async({page})=>{
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const asOf=new Date().toISOString();
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(new Date(asOf));
  const checkOut=new Date(Date.parse(date)+86400000).toISOString().slice(0,10);
  const context=page.locator('[data-overview-slot=context]');
  const rows=context.locator('[data-booked-birthday-row]');
  for(const count of [2,0,5]){
    const bookedBirthdays=Array.from({length:count},(_,i)=>({
      date,guestID:'g'+i,reservationID:'r'+i,guestName:'Sample Guest '+i,birthdayDate:date,checkIn:date,checkOut,
      confirmedAt:asOf,reservationConfirmedAt:asOf,birthdayInDays:0,stayStatus:'In house'
    }));
    const sample=overviewFixture(date,asOf,{context:{state:'CURRENT',source:'Synthetic',date,asOf,
      data:{turnovers:29,bookedBirthdays,birthdayDate:date,birthdays:count,birthdayEvidence:{state:'CURRENT',asOf}}}});
    await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:sample}));
    await page.goto('/operations/overview');
    await expect(context.getByText('29',{exact:true}).last()).toBeVisible();
    await expect(rows).toHaveCount(count);
    await context.locator('.card').evaluate(card=>{card.style.minHeight='760px'});
    const heading=await context.locator('[data-birthday-heading]').boundingBox();
    const details=context.locator('[data-birthday-explanation] summary');
    if(count){
      const first=await rows.first().boundingBox(),last=await rows.last().boundingBox();
      expect(first.y-heading.y-heading.height).toBeLessThan(20);
      expect((await details.boundingBox()).y-last.y-last.height).toBeLessThan(20);
    }
    await details.click();
    await expect(context.locator('[data-birthday-freshness]')).toBeVisible();
    await page.unroute('**/api/operations/staff-overview*');
  }
});

test('Bar goal stays steady until reload on Overview and Front Desk',async({page})=>{
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  let percent=26.4;
  await page.route('**/api/operations/house-bar-goal',route=>{
    const now=new Date();
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(now);
    return route.fulfill({json:{ok:true,date,asOf:now.toISOString(),percent,pace:percent===26.4?'STALE':'ON_PACE'}});
  });
  const goal=page.locator('[data-house-bar-goal]');
  for(const path of ['/operations/overview','/app']){
    percent=26.4;
    await page.goto(path);
    await expect(goal).toHaveText('Bar · 26.4% of goal · stale',{timeout:15000});
    percent=33;
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.setViewportSize({width:960,height:1280});
    await expect(goal.locator('[data-pace=STALE]')).toBeVisible();
    await expect(goal.getByRole('progressbar')).toHaveAttribute('aria-valuenow','26.4');
    await page.reload();
    await expect(goal).toHaveText('Bar · 33.0% of goal',{timeout:15000});
    await expect(goal.locator('[data-pace=ON_PACE]')).toBeVisible();
  }
});
