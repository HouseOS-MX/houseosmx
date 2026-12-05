import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

test('Front Desk and Owner open and print the same saved turnover sheet',async({page,baseURL})=>{
  const dateParts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const parts=Object.fromEntries(dateParts.map(p=>[p.type,p.value]));
  const day=new Date(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z');
  if(Number(parts.hour)<7)day.setUTCDate(day.getUTCDate()-1);
  const date=day.toISOString().slice(0,10),beds=['02 · El Backpacker · Bed 1','06 · El Popcorn · Bed 3'];
  expect((await page.request.get('/api/front-desk/turnover-report')).status()).toBe(401);
  await signInGuestPanelPreview(page,baseURL,'Owner');
  const db=new DatabaseSync(process.env.HOUSEOS_DB_PATH);
  const at=date+'T17:00:00Z',scope='front-desk-turnover-sheet-'+date;
  try{
    db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?)').run(scope,JSON.stringify({date,capturedAt:at,beds}),at,'Synthetic sheet');
    for (const [role,width] of [['Owner',1280],['Reception',390]]) {
      if(role==='Reception')await signInGuestPanelPreview(page,baseURL,role);
      await page.setViewportSize({width,height:844});await page.goto('/app');
      const link=page.getByRole('link',{name:'View and print turnover sheet'});
      await expect(link).toBeVisible();
      const headings=await page.locator('section > .cardhead > h3').allTextContents();
      const index=headings.indexOf('Housekeeping turnover report');
      expect(headings.slice(index-1,index+2)).toEqual(['House map','Housekeeping turnover report','Beds awaiting verification']);
      const popupPromise=page.waitForEvent('popup');await link.click();const sheet=await popupPromise;
      await expect(sheet.getByRole('listitem')).toHaveText(beds);
      await sheet.reload();await expect(sheet.getByRole('listitem')).toHaveText(beds);
      await sheet.evaluate(()=>{window.print=()=>{document.body.dataset.printed='yes'}});
      await sheet.getByRole('button',{name:'Print'}).click();await expect(sheet.locator('body')).toHaveAttribute('data-printed','yes');
      await sheet.emulateMedia({media:'print'});await expect(sheet.getByRole('button',{name:'Print'})).toBeHidden();
      await expect(sheet.getByRole('listitem').last()).toBeVisible();await sheet.close();
    }
  }finally{db.prepare('DELETE FROM shared_documents WHERE scope=?').run(scope);db.close()}
});
