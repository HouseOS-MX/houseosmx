import {test,expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

test('Messages publishes, updates and removes a shared Front Desk announcement',async({browser,page,baseURL},testInfo)=>{
  const message='Birthday tomorrow · 4 returning guests';
  const endpoint='/api/front-desk/announcement';
  expect((await page.request.get(endpoint)).status()).toBe(401);
  await signInGuestPanelPreview(page,baseURL,'Owner');
  await page.goto('/tools/messages');
  const editor=page.getByRole('region',{name:'House announcement'});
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
    await expect(houseBanner.getByRole('button')).toHaveAccessibleName(message+' — Pause scrolling');
    await expect(houseBanner).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    const between=await houseBanner.evaluate(el=>
      el.previousElementSibling?.getAttribute('data-overview-slot')==='programming'&&
      el.nextElementSibling?.getAttribute('data-overview-slot')==='signals');
    expect(between).toBe(true);
  }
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
      await expect(banner.getByRole('button')).toHaveAccessibleName(message+' — Pause scrolling');
      await desk.evaluate(()=>document.fonts.ready);
      const style=await banner.evaluate(el=>{
        const button=el.querySelector('button'),track=button.firstElementChild,css=getComputedStyle(button);
        return {size:css.fontSize,font:document.fonts.check('600 24px "House Bitcount"'),animated:getComputedStyle(track).animationName!=='none',
          withinWidth:el.getBoundingClientRect().right<=innerWidth+1};
      });
      expect(style).toEqual({size:'24px',font:true,animated:true,withinWidth:true});
      await banner.getByRole('button').click();await expect(banner.getByRole('button')).toHaveAttribute('aria-pressed','true');
      await banner.screenshot({path:testInfo.outputPath('announcement-'+width+'.png')});
    }
    await desk.emulateMedia({reducedMotion:'reduce'});
    expect(await banner.locator('button > span').evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
    await input.fill('Updated announcement');await publish.click();
    await expect(input).toHaveValue('Updated announcement');await expect(publish).toBeDisabled();
    await desk.reload();await expect(banner.getByRole('button')).toHaveAccessibleName(/Updated announcement/);
    await overview.reload();await expect(houseBanner.getByRole('button')).toHaveAccessibleName(/Updated announcement/);
    await editor.getByRole('button',{name:'Remove announcement'}).click();await expect(editor.getByRole('status')).toHaveText('Removed from Front Desk and House Overview.');
    await desk.reload();await expect(desk.getByRole('link',{name:'View and print turnover sheet'})).toBeVisible();
    await expect(banner).toHaveCount(0);
    const emptyRead=overview.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.ok());
    await overview.reload();await emptyRead;await expect(houseBanner).toHaveCount(0);
  }finally{await other.close();}
});
