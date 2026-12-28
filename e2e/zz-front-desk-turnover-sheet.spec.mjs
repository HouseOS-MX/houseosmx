import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

test('Front Desk and Owner reprint current beds and can reopen the original sheet',async({page,baseURL})=>{
  const dateParts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const parts=Object.fromEntries(dateParts.map(p=>[p.type,p.value]));
  const day=new Date(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z');
  if(Number(parts.hour)<7)day.setUTCDate(day.getUTCDate()-1);
  const date=day.toISOString().slice(0,10),beds=['02 · El Backpacker · Bed 1','06 · El Popcorn · Bed 3'];
  expect((await page.request.get('/api/front-desk/turnover-report')).status()).toBe(401);
  await signInGuestPanelPreview(page,baseURL,'Owner');
  const db=new DatabaseSync(process.env.HOUSEOS_DB_PATH);
  const at=date+'T17:30:00Z',scope='front-desk-turnover-sheet-'+date;
  const pms='canonical:8335835769864192:pms-today',work='housekeeping-'+date;
  const backups=new Map();
  const read=key=>db.prepare('SELECT * FROM shared_documents WHERE scope=?').get(key);
  const put=(key,state)=>{
    if(!backups.has(key))backups.set(key,read(key));
    db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?)').run(key,JSON.stringify(state),new Date().toISOString(),'Turnover test');
  };
  const source=JSON.parse(read(pms).state_json);
  const publishBeds=(numbers)=>{
    const stamp=new Date().toISOString();
    const units=numbers.map(n=>({roomID:'sheet-6-'+n,roomName:'06 - Bed '+n,roomOccupied:false,roomBlocked:false,occupancyState:'VACANT'}));
    const departures=units.map(unit=>({reservationID:'sheet-res-'+unit.roomID,guestName:'Synthetic checkout',guestCount:1,occupiedUnits:1,status:'checked_out',checkIn:date,checkOut:date,assignedRooms:[unit]}));
    put(pms,{...source,serviceDate:date,syncedAt:stamp,data:{...source.data,date,asOf:stamp,inHouse:[],departures,arrivals:[],activity:{inHouseUnits:0,inHouseUnitIds:[],lateArrivalUnitIds:['late']},
        completedMapUses:{},turnoverDay:{due:[],overnight:['empty'],unblocked:['released'],blocked:[]},
        housekeeping:[...units,...[['late','05 - Bed 2'],['empty','22 PR el party forever f3'],['released','23 - Bed 4'],['blocked','08 - Bed 1']].map(([roomID,roomName])=>({roomID,roomName,roomOccupied:false,roomBlocked:roomID==='blocked',occupancyState:'VACANT'}))],counts:{...source.data.counts,departures:units.length,housekeepingAvailable:true}}});
    put(work,Object.fromEntries(units.map(unit=>['turnover-'+date+'-'+unit.roomID,{status:'SUBMITTED',evidence:[]}])));
  };
  try{
    // These beds were submitted under the regular handoff. Keep the fixture
    // independent of the temporary 11:00–13:30 training window in Mexico City.
    put('turnover-training-apapacho-v1',{version:1,propertyId:'8335835769864192',enabled:false});
    put(scope,{date,capturedAt:at,scheduledMinute:690,beds:[...beds].reverse()});
    put('house',{...JSON.parse(read('house')?.state_json??'{}'),operatingDate:date,guestCases:[],rooms:{},roomControls:{}});
    for (const [role,width] of [['Owner',1280],['Reception',390]]) {
      publishBeds([4,3]);
      if(role==='Reception')await signInGuestPanelPreview(page,baseURL,role);
      await page.setViewportSize({width,height:844});await page.goto('/app');
      const link=page.getByRole('link',{name:'View and print turnover sheet'});
      await expect(link).toBeVisible();
      const card=page.locator('section').filter({has:page.getByRole('heading',{name:'Housekeeping turnover report'})}).last();
      await expect(card).toContainText('Daily at 11:30 a.m. · Mexico City');
      await expect(card.getByRole('status')).toHaveText('1 bed added · 1 off the list · 3 condition checks added since 11:30 a.m.');
      await expect(link).toHaveCSS('background-color',await link.evaluate(el=>{
        const chip=document.createElement('span');chip.style.color='var(--orange)';
        el.appendChild(chip);const color=getComputedStyle(chip).color;chip.remove();return color;
      }));
      const headings=await page.locator('section > .cardhead > h3').allTextContents();
      const index=headings.indexOf('Housekeeping turnover report');
      expect(headings.slice(index-1,index+2)).toEqual(['House map','Housekeeping turnover report','Beds awaiting verification']);
      const inspectionBeds=page.getByRole('region',{name:'Beds awaiting physical inspection'}).locator('summary b');
      // A single dorm inspection covers both due beds. The printed work list below still itemizes each one.
      await expect(inspectionBeds).toHaveText(['Dorm 6 · Beds 3, 4']);
      const choices=page.getByRole('region',{name:'Beds awaiting physical inspection'}).locator('[data-testid^="dorm-bed-"]');
      await expect(choices).toHaveText([/^Bed 3 · /,/^Bed 4 · /]);
      const popupPromise=page.waitForEvent('popup');await link.click();const sheet=await popupPromise;
      const cleaning=sheet.getByRole('list',{name:'Rooms and beds'}).getByRole('listitem');
      const condition=sheet.getByRole('list',{name:'Condition checks'}).getByRole('listitem');
      await expect(sheet.getByRole('heading',{name:'Cleaning Required (2)'})).toBeVisible();
      await expect(condition).toHaveText([/05 .*Bed 2 .*Arrival still pending/,/22 .*Vacant overnight/,/23 .*Bed 4 .*Block ended/]);
      const current=['06 · El Popcorn · Bed 3','06 · El Popcorn · Bed 4 Added since 11:30'];
      await expect(cleaning).toHaveText(current);
      await sheet.reload();await expect(cleaning).toHaveText(current);await expect(condition).toHaveCount(3);
      publishBeds([5,4]);
      await sheet.addInitScript(()=>{window.print=()=>{document.body.dataset.printed='yes'}});
      await sheet.getByRole('button',{name:'Print current sheet'}).click();await expect(sheet.locator('body')).toHaveAttribute('data-printed','yes');
      await expect(condition).toHaveCount(3);await expect(cleaning).toHaveText([current[1],'06 · El Popcorn · Bed 5 Added since 11:30']);
      await sheet.getByRole('link',{name:'View original 11:30 a.m. sheet'}).click();
      await expect(sheet.getByRole('listitem')).toHaveText(beds);
      await sheet.getByRole('button',{name:'Print',exact:true}).click();
      await expect(sheet.locator('body')).toHaveAttribute('data-printed','yes');
      await sheet.emulateMedia({media:'print'});await expect(sheet.getByRole('button',{name:'Print'})).toBeHidden();
      await expect(sheet.getByRole('listitem').last()).toBeVisible();await sheet.close();
      await page.reload();
      await expect(card.getByRole('status')).toHaveText('2 beds added · 2 off the list · 3 condition checks added since 11:30 a.m.');
      expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
    put(scope,{date,capturedAt:date+'T17:03:00Z',beds});
    const legacy=await page.request.get('/api/front-desk/turnover-report?view=original');
    expect(await legacy.text()).toContain('Original 11 a.m. sheet');
  }finally{
    for (const [key,row] of backups) {
      if(row)db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)').run(key,row.revision,row.state_json,row.updated_at,row.updated_by);
      else db.prepare('DELETE FROM shared_documents WHERE scope=?').run(key);
    }
    db.close();
  }
});
