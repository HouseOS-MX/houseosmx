import {test,expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

test('Messages independently manages three continuous announcements for Front Desk and House Overview',async({browser,page,baseURL},testInfo)=>{
  test.setTimeout(120_000);
  const message='Birthday tomorrow · 4 returning guests';
  const endpoint='/api/front-desk/announcement';
  expect((await page.request.get(endpoint)).status()).toBe(401);
  await signInGuestPanelPreview(page,baseURL,'Owner');
  await page.goto('/tools/messages');
  const area=page.getByRole('region',{name:'House announcements'});
  const editor=area.getByRole('group',{name:'Front Desk'});
  const bar=area.getByRole('group',{name:'Bar'});
  const owner=area.getByRole('group',{name:'MGMT'});
  await expect(area).toContainText('Charcoal · Front Desk');
  await expect(area).toContainText('Green · Bar');
  await expect(area).toContainText('Red · MGMT');
  const input=editor.getByRole('textbox');
  const publish=editor.getByRole('button',{name:'Publish announcement'});
  await input.fill(message);await page.reload();await expect(input).toHaveValue(message);
  await publish.click();await expect(editor.getByRole('status')).toHaveText('Published on Front Desk and House Overview.');
  const overview=await page.context().newPage();
  const houseBanner=overview.getByRole('complementary',{name:'Special announcement'});
  await overview.goto('/operations/overview');
  for(const width of [1280,390]){
    await overview.setViewportSize({width,height:844});
    await overview.reload();
    await expect(houseBanner.getByRole('button')).toHaveAccessibleName('Front Desk — '+message+' — Pause scrolling');
    await expect(houseBanner).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    const between=await houseBanner.evaluate(el=>
      el.previousElementSibling?.getAttribute('data-overview-slot')==='programming'&&
      el.nextElementSibling?.getAttribute('data-overview-slot')==='signals');
    expect(between).toBe(true);
  }
  expect((await page.request.put(endpoint+'?channel=all',{data:{text:'invalid',revision:0}})).status()).toBe(400);
  expect((await page.request.get(endpoint+'?channel=unknown')).status()).toBe(400);
  const first=await (await page.request.get(endpoint)).json();
  const duplicate=await page.request.put(endpoint,{data:{text:message,revision:first.revision-1}});
  expect(await duplicate.json()).toEqual(first);
  const conflict=await page.request.put(endpoint,{data:{text:'Superseded draft',revision:first.revision-1}});
  expect(conflict.status()).toBe(409);
  const other=await browser.newContext({baseURL});
  try{
    const desk=await other.newPage();await signInGuestPanelPreview(desk,baseURL,'Reception');
    const banner=desk.getByRole('complementary',{name:'Special announcement'});
    await desk.goto('/app');
    for (const width of [1280,390]){
      await desk.setViewportSize({width,height:844});await desk.reload();
      await expect(banner.getByRole('button')).toHaveAccessibleName('Front Desk — '+message+' — Pause scrolling');
      await desk.evaluate(()=>document.fonts.ready);
      const style=await banner.evaluate(el=>{
        const button=el.querySelector('button'),track=button.lastElementChild.firstElementChild,css=getComputedStyle(button);
        return {size:css.fontSize,font:document.fonts.check('600 20px "House Bitcount"'),animated:getComputedStyle(track).animationName!=='none',
          withinWidth:el.getBoundingClientRect().right<=innerWidth+1};
      });
      expect(style).toEqual({size:'20px',font:true,animated:true,withinWidth:true});
      await banner.getByRole('button').click();await expect(banner.getByRole('button')).toHaveAttribute('aria-pressed','true');
      await banner.screenshot({path:testInfo.outputPath('announcement-'+width+'.png')});
    }
    await desk.emulateMedia({reducedMotion:'reduce'});
    expect(await banner.locator('button > span:last-child > span').evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
    const reduced=await banner.getByRole('button').evaluate(button=>{
      const lane=button.lastElementChild,copy=lane.firstElementChild.firstElementChild;
      return lane.scrollWidth<=lane.clientWidth+1&&getComputedStyle(copy,'::after').display==='none';
    });
    expect(reduced).toBe(true);
    await input.fill('Updated announcement');await publish.click();
    await expect(input).toHaveValue('Updated announcement');await expect(publish).toBeDisabled();
    await desk.reload();await expect(banner.getByRole('button')).toHaveAccessibleName(/Updated announcement/);
    await overview.reload();await expect(houseBanner.getByRole('button')).toHaveAccessibleName(/Updated announcement/);
    await bar.getByRole('textbox').fill('Go!');
    await owner.getByRole('textbox').fill('Welcome');
    await page.reload();
    for(const [row,text] of [[bar,'Go!'],[owner,'Welcome']]){
      await expect(row.getByRole('textbox')).toHaveValue(text);
      await row.getByRole('button',{name:'Publish announcement'}).click();
      await expect(row.getByRole('status')).toContainText('Published on Front Desk and House Overview.');
    }
    await page.reload();
    await expect(input).toHaveValue('Updated announcement');
    await expect(bar.getByRole('textbox')).toHaveValue('Go!');
    await expect(owner.getByRole('textbox')).toHaveValue('Welcome');
    await desk.emulateMedia({reducedMotion:'no-preference'});
    for(const [view,board,label] of [[overview,houseBanner,'overview'],[desk,banner,'desk']]){
      await view.reload();
      const rows=board.getByRole('button');
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(0)).toHaveAccessibleName(/Front Desk — Updated announcement/);
      await expect(rows.nth(1)).toHaveAccessibleName(/Bar — Go!/);
      await expect(rows.nth(2)).toHaveAccessibleName(/MGMT — Welcome/);
      await expect(rows.nth(0)).toHaveCSS('color','rgb(38, 38, 34)');
      await expect(rows.nth(1)).toHaveCSS('color','rgb(57, 129, 94)');
      await expect(rows.nth(2)).toHaveCSS('color','rgb(139, 70, 57)');
      await view.evaluate(()=>document.fonts.ready);
      expect(await rows.evaluateAll(buttons=>buttons.map(button=>button.firstElementChild.textContent))).toEqual(['Desk','Bar','MGMT']);
      for(const width of [320,390,1024,1440]){
        await view.setViewportSize({width,height:844});
        await expect.poll(()=>rows.evaluateAll(buttons=>buttons.every(button=>{
          const tag=button.firstElementChild,lane=button.lastElementChild,track=lane.firstElementChild,part=track.firstElementChild;
          const dot=getComputedStyle(part,'::after');
          const advance=part.getBoundingClientRect().width;
          return tag.scrollWidth<=tag.clientWidth+1&&tag.getBoundingClientRect().right<=lane.getBoundingClientRect().left+1&&
            getComputedStyle(tag).transform==='none'&&getComputedStyle(lane).overflow==='hidden'&&
            dot.width==='5px'&&dot.height==='5px'&&dot.backgroundColor===getComputedStyle(button).color&&
            getComputedStyle(button).paddingTop==='5px'&&tag.clientWidth<=52&&getComputedStyle(tag).color===getComputedStyle(part).color&&lane.clientWidth>0&&
            advance>0&&track.getBoundingClientRect().width>=lane.clientWidth+advance-1&&
            Math.abs(parseFloat(getComputedStyle(track).animationDuration)*22.4-advance)<0.1&&
            button.getBoundingClientRect().right<=innerWidth+1;
        }))).toBe(true);
        await board.screenshot({path:testInfo.outputPath(label+'-rows-'+width+'.png')});
      }
      await rows.nth(1).click();
      await expect(rows.nth(1)).toHaveAttribute('aria-pressed','true');
      await expect(rows.nth(0)).toHaveAttribute('aria-pressed','false');
      await expect(rows.nth(2)).toHaveAttribute('aria-pressed','false');
    }
    for(const row of [bar,owner]){
      await row.getByRole('button',{name:'Remove announcement'}).click();
      await expect(row.getByRole('status')).toContainText('Removed from Front Desk and House Overview.');
      await overview.reload();
      await expect(houseBanner.getByRole('button')).toHaveCount(row===bar?2:1);
      await expect(houseBanner.getByRole('button').first()).toHaveAccessibleName(/Updated announcement/);
    }
    await editor.getByRole('button',{name:'Remove announcement'}).click();await expect(editor.getByRole('status')).toHaveText('Removed from Front Desk and House Overview.');
    await desk.reload();await expect(desk.getByRole('link',{name:'View and print turnover sheet'})).toBeVisible();
    await expect(banner).toHaveCount(0);
    const emptyRead=overview.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.ok());
    await overview.reload();await emptyRead;await expect(houseBanner).toHaveCount(0);
  }finally{await other.close();}
});
