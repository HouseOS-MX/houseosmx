import {test,expect} from '@playwright/test';
import {guestPanelFixture,signInGuestPanelPreview,installGuestPanelFixture} from './helpers/front-desk-guest-panels.mjs';

for(const width of [1280,390])test(`Front Desk guest panels preserve qualified actions, disclosures and layout at ${width}`,async({page,baseURL})=>{
 await page.setViewportSize({width,height:950});await signInGuestPanelPreview(page,baseURL,'Reception');
 for(const kind of ['partial','active','complete','unavailable']){
  await page.unroute('**/api/integrations/cloudbeds/guest-intelligence*');await page.unroute('**/api/guest-moments');
  const fixture=guestPanelFixture(kind),tracked=await installGuestPanelFixture(page,fixture,kind);await page.goto('/app');
  const moments=page.locator('[data-guest-moments-host]'),returning=page.getByRole('region',{name:'Returning guests',exact:true});
  await expect(page.getByRole('heading',{name:'Guest Moments',exact:true})).toBeVisible();await expect(returning).not.toContainText('Reading Cloudbeds');
  await expect(moments).toContainText('Birthdays · next 7 days');await expect(returning).toContainText('Today · arriving guests');
  await expect(page.locator('[data-guest-moments-host]')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'Upcoming birthdays',exact:true})).toHaveCount(0);
  const planning=page.getByRole('region',{name:'Celebration planning',exact:true});
  for(const card of [moments,returning,planning])await expect(card).toHaveCSS('background-color','rgb(247, 245, 239)');
  const a=await moments.boundingBox(),b=await returning.boundingBox();
  expect(Math.abs(a.width-b.width)).toBeLessThan(1);
  if(width===1280){
   expect(Math.abs(a.y-b.y)).toBeLessThan(1);
   expect(Math.abs(a.height-b.height)).toBeLessThan(1);
   expect(b.x).toBeGreaterThan(a.x);
  }else expect(b.y).toBeGreaterThanOrEqual(a.y+a.height);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  if(kind==='partial'){
   await expect(returning).toContainText('107 guests remain unknown.');await expect(returning.getByRole('status')).not.toContainText('0 confirmed returning');
   await expect(moments.locator('[data-birthday-celebrations]>details:not([open])')).toHaveCount(1);
   const source=moments.getByText('Coverage and source',{exact:true});await source.focus();await source.press('Enter');
   await expect(moments.locator('[data-guest-moments-source] time')).toBeVisible();await expect(moments.locator('[data-guest-moments-source] time')).toHaveAttribute('datetime',fixture.at);await expect(moments.locator('[data-guest-moments-source] time')).toContainText('CDMX');
  }
  if(kind==='active'){
   await expect(returning).toContainText('2+ CONFIRMED');await expect(returning).toContainText('Alex Example');await expect(returning).toContainText('Sam Example');
   await moments.getByRole('button',{name:'Review plan',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await expect(dialog.locator('textarea[name="plan"]')).toHaveValue('A small greeting at the agreed time.');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);
  }
  if(kind==='complete')await expect(returning).toContainText('0 confirmed returning guests still expected today.');
  if(kind==='unavailable'){await expect(returning).toContainText('Returning-guest status unknown.');await expect(returning.getByRole('status')).not.toContainText('0 confirmed returning');}
  await returning.getByText('Source and definition',{exact:true}).click();await expect(returning.getByText(/Cloudbeds Repeat Guest Flag is not supplied/)).toBeVisible();
  await moments.getByText(/Retained \/ history ·/).click();await expect(moments.getByText(/^Historical Example 1 · .* · COMPLETED$/)).toBeVisible();
  expect(tracked.writes).toEqual([]);
  await page.reload();await expect(returning.getByText('Source and definition',{exact:true})).toBeVisible();await expect(moments.getByText(/Retained \/ history · 3 saved records/)).toBeVisible();
 }
});
