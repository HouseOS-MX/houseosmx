import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import {checkDepartureRetries} from './departure-retries.mjs';

export async function prepareStaffSaves({owner,desk,roles,run,baseline}) {
  const eventId = 'REHEARSAL-EVENT-'+run;
  const longText = ('Synthetic release '+run+' · welcome team\n').repeat(18).trim();
  const entries = [];
  const failures = [];
  function failureMessage(error){
    return String(error.message).split('\n').slice(0,8).join(' ').replace(/https?:\/\/[^\s]+/g,'[preview]').slice(0,550);
  }
  async function draft(name, context, path, setup) {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    try {
      const response = await page.goto(path);
      assert.equal(await response.headerValue('x-inspection-preview'),baseline,'Draft page must come from the baseline deployment');
      const exercise = await setup(page);
      // Keep the real old document and its unsaved fields, but avoid running dozens
      // of unrelated background polling loops on one synthetic property at once.
      const tab=await context.newCDPSession(page);
      await tab.send('Page.setWebLifecycleState',{state:'frozen'});
      entries.push({name,page,exercise,tab});
    } catch (error) {
      console.error('DRAFT FAILED', name, error.name, failureMessage(error));
      failures.push(name);
      await page.close();
    }
  }
  await draft('Event Brief',owner,'/tools/events',async page=>{
    await page.locator('.tool-toolbar-left select').selectOption(eventId);
    const intention = page.getByLabel('Intention',{exact:true});
    const promise = page.getByLabel('Guest promise',{exact:true});
    await intention.fill(longText);
    await promise.fill('Every guest is welcomed '+run);
    return async checkedSave=>{
      await expect(intention).toHaveValue(longText);
      await checkedSave(page,'PUT','/api/shared/tools',page.getByRole('button',{name:'Save draft',exact:true}));
      await expect(page.getByRole('status').filter({hasText:'Event plan saved'})).toBeVisible();
      await page.reload();
      await page.locator('.tool-toolbar-left select').selectOption(eventId);
      await expect(intention).toHaveValue(longText);
      await expect(promise).toHaveValue('Every guest is welcomed '+run);
      const canonical = await owner.request.get('/api/shared/tools');
      assert(canonical.ok());
      const plans = (await canonical.json()).state.eventPlans.filter(row=>row.eventId===eventId);
      assert.equal(plans.length,1,'Expected exactly one saved Event Brief for the synthetic event');
      assert.equal(plans[0].intention,longText,'Saved Event Brief must preserve the complete intention');
    };
  });
  await draft('Expense entry',owner,'/operations/money/expenses',async page=>{
    await page.getByRole('button',{name:'+ Actual expense',exact:true}).click();
    const form = page.getByRole('form',{name:'Actual expense editor'});
    const text = 'Synthetic expense '+run;
    await form.getByLabel('Amount',{exact:true}).fill('12.34');
    await form.getByLabel('Description',{exact:true}).fill(text);
    await form.getByLabel('P&L treatment',{exact:true}).selectOption('PNL_COST');
    return async checkedSave=>{
      await expect(form.getByLabel('Description',{exact:true})).toHaveValue(text);
      await checkedSave(page,'POST','/api/money/expenses',form.getByRole('button',{name:'Save actual expense'}));
      await page.reload();
      const savedRow=page.getByRole('region',{name:'Saved expenses'}).getByRole('row').filter({hasText:text});
      await expect(savedRow).toHaveCount(1,{timeout:15000});
      await expect(savedRow).toContainText('12.34');
      const canonical=await owner.request.get('/api/money/expenses');
      assert(canonical.ok());
      const matches=(await canonical.json()).summary.rows.filter(row=>row.description===text);
      assert.equal(matches.length,1);
      assert.equal(matches[0].amount,12.34);
    };
  });
  for (const type of ['EVENT','SPECIAL_DATE','OPERATING','MAINTENANCE','MARKETING','DEADLINE']) {
    await draft('Calendar '+type,owner,'/tools/calendar',async page=>{
      const form=page.getByRole('form',{name:'Create calendar object'});
      const title='Rehearsal '+type+' '+run;
      await form.getByRole('combobox').first().selectOption(type);
      for (const [name,value] of Object.entries({title,location:'Synthetic room',owner:'Synthetic host',start:'17:00',end:'19:00',promise:longText})) {
        await form.locator('[name="'+name+'"]').fill(value);
      }
      return async checkedSave=>{
        await expect(form.locator('[name=promise]')).toHaveValue(longText);
        await checkedSave(page,'PUT','/api/shared/tools',form.getByRole('button',{name:/Create draft for/}));
        await expect(page.getByRole('status').filter({hasText:'Draft saved to shared state'})).toBeVisible();
        await page.reload();
        const document=await owner.request.get('/api/shared/tools');
        assert(document.ok());
        const rows=(await document.json()).state.calendarEvents.filter(row=>row.title===title);
        assert.equal(rows.length,1);
        assert.equal(rows[0].type,type);
        assert.equal(rows[0].promise,longText);
        assert.equal(rows[0].location,'Synthetic room');
      };
    });
  }
  await draft('Payment request',owner,'/operations/money?tab=payments',async page=>{
    const vendor='Synthetic release payee '+run;
    await page.getByRole('button',{name:'+ Payment request',exact:true}).click();
    const form=page.getByRole('form',{name:'Payment request form'});
    await form.getByLabel('Vendor / payee').fill(vendor);
    await form.getByLabel('Amount MXN').fill('1.23');
    await form.getByLabel('Due date').fill('2099-12-01');
    await form.getByLabel('Purpose',{exact:true}).fill(longText);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/money/payments',form.getByRole('button',{name:'Create request'}));
      await page.reload();
      await expect(page.locator('.row').filter({hasText:vendor})).toHaveCount(1,{timeout:15000});
      const readback=await owner.request.get('/api/money/payments');
      assert(readback.ok());
      const rows=(await readback.json()).payments.filter(p=>p.vendor===vendor);
      assert.equal(rows.length,1);
      assert.equal(rows[0].purpose,longText);
      assert.equal(rows[0].status,'REQUESTED');
    };
  });
  const sheetId='REHEARSAL-SHEET-'+run;
  await draft('Event Day Sheet checklist',owner,'/operations/events/'+sheetId,async page=>{
    const row=page.getByRole('article',{name:'Day Sheet action Synthetic welcome check'});
    const observation=row.getByLabel('Operational observation for Synthetic welcome check');
    const text='Synthetic shift observation '+run;
    await observation.fill(text);
    return async checkedSave=>{
      await expect(observation).toHaveValue(text);
      await checkedSave(page,'PATCH','/api/events/'+sheetId+'/execution',row.getByRole('button',{name:'Save action update'}));
      await expect(row.getByRole('status')).toContainText('saved');
      await page.reload();
      await expect(observation).toHaveValue(text);
      const read=await page.request.get('/api/events/'+sheetId+'/execution');
      assert(read.ok());
      const rows=(await read.json()).plan.departmentWork.filter(a=>a.id==='desk-welcome');
      assert.equal(rows.length,1);
      assert.equal(rows[0].observation,text);
      // A new edit on the candidate must also survive an unsubmitted refresh.
      await observation.fill(text+' unfinished');
      await page.reload();
      await expect(observation).toHaveValue(text+' unfinished');
    };
  });
  await draft('Manual signal',owner,'/operations/signals',async page=>{
    const reportTitle='Synthetic manual signal '+run;
    await page.getByRole('button',{name:'Record Signal',exact:true}).click();
    await page.getByLabel('Source platform').fill('Synthetic desk log');
    await page.getByLabel('Original evidence / reported facts').fill(longText);
    await page.getByLabel('Title',{exact:true}).fill(reportTitle);
    await page.getByLabel('Existing operating Standard').selectOption('4a8ba9dc-e4ef-4e16-92dd-766fff765398');
    await page.getByLabel('Exact excerpt for this issue').fill('welcome team');
    await page.getByLabel('Responsible operating function').fill('Front Desk');
    await page.getByLabel('Next required action').fill('Check with the synthetic shift lead.');
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/operations/manual-signals',page.getByRole('button',{name:'Save WATCHING signal(s)'}));
      await expect(page.getByRole('status').filter({hasText:'canonical readback confirmed'})).toBeVisible();
      await page.reload();
      const response=await page.request.get('/api/operations/manual-signals');
      assert(response.ok());
      const {workspace}=await response.json();
      const matches=workspace.signals.filter(row=>row.title===reportTitle);
      assert.equal(matches.length,1,'Expected one saved signal after repeated submission');
      const detail=await page.request.get('/api/operations/manual-signals?id='+matches[0].id);
      assert(detail.ok());
      assert.equal((await detail.json()).detail.source.payload_json.source.text,longText);
      await page.getByRole('button',{name:'Record Signal',exact:true}).click();
      await page.getByLabel('Original evidence / reported facts').fill(longText+' unfinished');
      await page.reload();
      await page.getByRole('button',{name:'Record Signal',exact:true}).click();
      await expect(page.getByLabel('Original evidence / reported facts')).toHaveValue(longText+' unfinished');
    };
  });
  await draft('Staff profile creation',owner,'/tools/people',async page=>{
    const button=page.getByRole('button',{name:'Create person',exact:true});
    const form=page.locator('form').filter({has:button});
    const name='Synthetic shift colleague '+run;
    await form.locator('[name=name]').fill(name);
    await form.locator('[name=notes]').fill(longText);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/people',button);
      await page.reload();
      const response=await owner.request.get('/api/shared/tools');
      assert(response.ok());
      const matches=(await response.json()).state.people.filter(p=>p.name===name);
      assert.equal(matches.length,1);assert.equal(matches[0].notes,longText);
    };
  });
  await draft('Staff file note',owner,'/tools/people',async page=>{
    const button=page.getByRole('button',{name:'Add record',exact:true});
    const form=page.locator('form').filter({has:button});
    const title='Synthetic shift review '+run;
    await form.locator('[name=title]').fill(title);
    await form.locator('[name=detail]').fill(longText);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/staff-files',button);
      await page.reload();
      const read=await owner.request.get('/api/staff-files?personId='+encodeURIComponent('REHEARSAL-PERSON-'+run));
      assert(read.ok());
      const rows=(await read.json()).records.filter(r=>r.title===title);
      assert.equal(rows.length,1);assert.equal(rows[0].detail,longText);
    };
  });
  await draft('Closing totals and photo',owner,'/tools/inspection-rehearsal-closing',async page=>{
    const panel=page.getByRole('region',{name:'Front Desk closing reconciliation'});
    const terminal=panel.getByLabel('Terminal close total · actual');
    const cash=panel.getByLabel('Counted cash · actual');
    const submit=panel.getByRole('button',{name:'Submit closing'});
    const photo='synthetic-closing-'+run+'.png';
    await expect(panel.getByLabel('Cloudbeds card payments · source truth')).toHaveValue('200');
    await terminal.fill('200');await cash.fill('100');
    await panel.locator('[type=file]').setInputFiles({name:photo,mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAO0lEQVRIiWNwSeugKWIYtSBtNIg6RlORy2hG6xgtKlxGS9O00QrHZbTKTBttVXSMNrzSRpuOHYO6dQ0ALvPIPWjehKoAAAAASUVORK5CYII=','base64')});
    await expect(panel.getByText(photo,{exact:true})).toBeVisible();
    return async (_checkedSave,candidate)=>{
      const retained=async()=>{
        await expect(terminal).toHaveValue('200');await expect(cash).toHaveValue('100');
        await expect(panel.getByText(photo,{exact:true})).toBeVisible();
      };
      await retained();
      let committed,clickedAt;
      await page.route('**/api/front-desk/closing',async route=>{
        if(route.request().method()!=='POST'||committed)return route.continue();
        const actual=await route.fetch();
        assert.equal(actual.headers()['x-inspection-preview'],candidate);
        const first=await actual.json();
        if(!actual.ok()||!first.ok){console.error('PREVIEW CLOSING RESPONSE:',actual.status(),String(first.error||'Unavailable').slice(0,200));await route.fulfill({response:actual});return;}
        console.log('SYNTHETIC SAVE MS POST /api/front-desk/closing',actual.status(),Date.now()-clickedAt);
        committed=first.record;
        await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Synthetic lost closing confirmation'})});
      });
      const firstResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/front-desk/closing',{timeout:45000});
      clickedAt=Date.now();
      await submit.click();
      const interrupted=await firstResponse;
      assert.equal(interrupted.status(),503,'The confirmed closing must reach the intentional lost-reply step');
      assert.equal((await interrupted.json()).error,'Synthetic lost closing confirmation');
      await expect(panel.getByText('Synthetic lost closing confirmation',{exact:true})).toBeVisible({timeout:15000});
      assert(committed?.submissionId);
      await page.reload();await retained();
      const confirmation=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/front-desk/closing');
      await submit.click();
      const reply=await confirmation;assert(reply.ok(),'Closing retry returned '+reply.status());
      const second=(await reply.json()).record;
      assert.equal(second.submissionId,committed.submissionId);assert.equal(second.evidence.length,1);
      assert.equal(second.evidence[0].id,committed.evidence[0].id);
      await page.reload();
      const saved=await desk.request.get('/api/front-desk/closing');assert(saved.ok());
      const {record}=await saved.json();
      assert.equal(record.submissionId,committed.submissionId);assert.equal(record.terminalTotal,200);assert.equal(record.countedCash,100);
      assert.equal(record.evidence.length,1);
    };
  });
  await draft('Bathroom condition report',roles.cleaning,'/operations/housekeeping/conditions',async page=>{
    const location='Synthetic bathroom '+run;
    const detail='Synthetic condition '+run;
    const form=page.getByTestId('w35-bathroom');
    const locationInput=form.locator('input').first();
    const observed=form.getByPlaceholder('What physically failed the Standard?');
    await locationInput.fill(location);
    await observed.fill(detail);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/housekeeping/condition',form.getByRole('button',{name:'Report condition failure'}));
      await page.reload();
      const saved=await owner.request.get('/api/housekeeping/condition');
      assert(saved.ok(),'Synthetic condition readback failed');
      const matches=(await saved.json()).requirements.filter(r=>r.observation.includes(detail));
      assert.equal(matches.length,1,'One condition after a repeated submission');
      await expect(page.getByTestId('w35-bathroom-requirement').filter({hasText:detail})).toHaveCount(1);
      await locationInput.fill(location+' again');
      await observed.fill(detail+' draft');
      await page.reload();
      await expect(locationInput).toHaveValue(location+' again');
      await expect(observed).toHaveValue(detail+' draft');
    };
  });
  await draft('Guest complaint',desk,'/app',async page=>{
    await page.getByRole('button',{name:'+ Guest complaint / request',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Log guest complaint or request'});
    await dialog.getByLabel('1 · Room').selectOption({index:1});
    await dialog.getByLabel('2 · Active reservation / guest').selectOption('TEST-GUEST-'+run);
    await dialog.getByLabel('3 · Guest issue type').selectOption('Complaint');
    await dialog.getByRole('textbox').fill(longText);
    return async checkedSave=>{
      await expect(dialog.getByRole('textbox')).toHaveValue(longText);
      await checkedSave(page,'POST','/api/guest-care',dialog.getByRole('button',{name:'Log guest case'}));
      await expect(dialog.getByRole('status')).toContainText('saved');
      await page.reload();
      await expect(page.locator('[data-guest-action-id]').filter({hasText:'Synthetic release '+run})).toHaveCount(1);
    };
  });
  await draft('Maintenance ticket',roles.maintenance,'/tools/maintenance',async page=>{
    const button=page.getByRole('button',{name:'Create maintenance ticket',exact:true});
    const form=page.locator('form').filter({has:button});
    const title='Synthetic maintenance '+run;
    await form.locator('[name=title]').fill(title);
    await form.locator('[name=area]').fill('Synthetic floor');
    await form.locator('[name=detail]').fill(longText);
    return async checkedSave=>{
      await checkedSave(page,'PUT','/api/shared/tools',button);
      await page.reload();
      const saved=await owner.request.get('/api/shared/tools');
      assert(saved.ok());
      const rows=(await saved.json()).state.maintenanceTickets.filter(r=>r.title===title);
      assert.equal(rows.length,1);assert.equal(rows[0].detail,longText);
    };
  });
  for(const kind of ['Cash','Exception']){
    await draft('Reception '+kind+' submission',owner,'/app',async page=>{
      await page.getByRole('button',{name:'+ '+kind,exact:true}).click();
      const form=page.locator('.action-drawer form');
      const title='Synthetic '+kind+' '+run;
      await form.locator('[name=title]').fill(title);
      await form.locator('[name=detail]').fill(longText);
      const isCash=kind==='Cash';
      if(isCash){
        await form.locator('[name=amount]').fill('35');
        await form.locator('[name=due]').fill('2026-12-10');
      }
      return async checkedSave=>{
        const path=isCash?'/api/money/cash':'/api/shared/house';
        if(!isCash)await expect(page.locator('.topbar')).toContainText('SYNCED',{timeout:30000});
        await checkedSave(page,isCash?'POST':'PUT',path,form.getByRole('button',{name:'Save + route'}));
        await page.reload();
        const saved=await owner.request.get('/api/shared/house');assert(saved.ok());
        const {state}=await saved.json();
        if(isCash){
          const rows=state.cashRequests.filter(row=>row.purpose===title);
          assert.equal(rows.length,1);assert.equal(rows[0].detail,longText);assert.equal(rows[0].amountRequested,35);
        }else{
          const rows=state.auditTrail.filter(row=>row.type==='EXCEPTION'&&row.record.includes(title));
          assert.equal(rows.length,1);assert(rows[0].record.includes(longText));
        }
      };
    });
  }
  await draft('Staff profile photo',owner,'/tools/people',async page=>{
    const person='REHEARSAL-PERSON-'+run;
    const endpoint='/api/staff-photos/'+person;
    const panel=page.getByRole('region',{name:'Profile photo for Synthetic rehearsal colleague'});
    const openEditor=async()=>{
      await page.locator('summary').filter({hasText:'Synthetic rehearsal colleague'}).first().click();
      await expect(panel).toBeVisible();
    };
    await openEditor();
    const photo={name:'synthetic-avatar.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAO0lEQVRIiWNwSeugKWIYtSBtNIg6RlORy2hG6xgtKlxGS9O00QrHZbTKTBttVXSMNrzSRpuOHYO6dQ0ALvPIPWjehKoAAAAASUVORK5CYII=','base64')};
    await panel.locator('[type=file]').setInputFiles(photo);
    return async (checkedSave)=>{
      // Other roster operations advance the canonical revision. Keep the original file
      // and use the explicit refresh path when the editor asks for a current revision.
      const upload=panel.getByRole('button',{name:'Upload photo',exact:true});
      const result=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===endpoint),upload.click()]);
      if(result[0].status()===409){
        await panel.getByRole('button',{name:'Refresh photo details'}).click();
        await checkedSave(page,'POST',endpoint,upload);
      }else{
        assert(result[0].ok(),'Profile photo save returned '+result[0].status());
        const response=await result[0].json();assert(response.version);
        const duplicate=await page.request.post(result[0].url(),{headers:{origin:new URL(result[0].url()).origin,'content-type':result[0].request().headers()['content-type']},data:result[0].request().postDataBuffer()});
        assert([200,409].includes(duplicate.status()),'The original upload must be confirmed or its stale revision rejected');
      }
      await expect(panel.getByText('Photo saved. Confirmed from the saved profile.',{exact:true})).toBeVisible({timeout:20000});
      await page.reload();await openEditor();
      const saved=await owner.request.get('/api/shared/tools');assert(saved.ok());
      const record=(await saved.json()).state.people.find(p=>p.id===person);
      assert.equal(record.photoAudit.filter(r=>r.action==='UPLOAD').length,1);
      const draftPhoto={...photo,name:'next-synthetic-avatar.png'};
      await expect(panel.locator('[type=file]')).toBeEnabled();
      await panel.locator('[type=file]').setInputFiles(draftPhoto);
      await expect(panel.getByText('Selected image · next-synthetic-avatar.png',{exact:true})).toBeVisible();
      await page.reload();await openEditor();
      await expect(panel.getByText('Selected image · next-synthetic-avatar.png',{exact:true})).toBeVisible();
      let uploads=0,committedStatus=0;
      const interrupt=async route=>{
        if(route.request().method()!=='POST')return route.continue();
        const response=await route.fetch();uploads++;committedStatus=response.status();
        return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Synthetic interruption after save'})});
      };
      await page.route('**'+endpoint,interrupt);
      const [interrupted]=await Promise.all([
        page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===endpoint),
        panel.getByRole('button',{name:'Change photo',exact:true}).click(),
      ]);
      await interrupted.finished();
      assert.equal(interrupted.status(),503);assert.equal(committedStatus,200,'Replacement upload must commit before losing its confirmation');
      await expect(panel.getByRole('button',{name:'Check whether it saved'})).toBeVisible();
      await page.unroute('**'+endpoint,interrupt);
      await page.reload();await openEditor();await panel.getByRole('button',{name:'Check whether it saved'}).click();
      await expect(panel.getByText('Photo saved. Confirmed from the saved profile.',{exact:true})).toBeVisible();
      const finalPhoto=await owner.request.get('/api/shared/tools');assert(finalPhoto.ok());
      const finalPerson=(await finalPhoto.json()).state.people.find(p=>p.id===person);
      assert.equal(uploads,1);assert.equal(finalPerson.photoAudit.filter(r=>r.action==='REPLACE').length,1);
    };
  });
  await draft('Handover transfer',owner,'/operations/handover?context=house',async page=>{
    const row=page.locator('.carry').filter({hasText:'Synthetic handover '+run});
    const open=()=>row.getByRole('button',{name:'Transfer ownership'}).click();
    await open();
    await row.getByLabel('Incoming owner').selectOption('REHEARSAL-PERSON-'+run);
    await row.getByRole('textbox').fill(longText);
    const list='/api/handover?context=house';
    async function read(){
      const reply=await owner.request.get(list);assert(reply.ok());
      const matches=(await reply.json()).rows.filter(row=>row.requirement.observation.includes('Synthetic handover '+run));
      assert.equal(matches.length,1);return matches[0];
    }
    const original=await read();
    return async checkedSave=>{
      await expect(row.getByLabel('Incoming owner')).toHaveValue('REHEARSAL-PERSON-'+run);
      await expect(row.getByRole('textbox')).toHaveValue(longText);
      await checkedSave(page,'PATCH','/api/requirements/'+original.requirement.id,row.getByRole('button',{name:'Request handover'}));
      await page.reload();
      const saved=await read();assert.equal(saved.requirement.id,original.requirement.id);
      assert.equal(saved.transfer.nextPersonId,'REHEARSAL-PERSON-'+run);
      assert.equal(saved.control.transfer.reason,longText);
      assert.equal(saved.transfer.pending,true);
      const detail=await owner.request.get('/api/requirements/'+original.requirement.id);assert(detail.ok());
      const events=(await detail.json()).events;
      assert.equal(events.filter(event=>event.eventType==='REQUIREMENT_REASSIGN'&&event.payload.action?.reason===longText).length,1);
    };
  });
  await draft('Reputation observation',owner,'/operations/reputation',async page=>{
    const count=String(2000+parseInt(run.slice(0,6),16));
    const rating=page.getByLabel('Rating (0–10)');
    const reviews=page.getByLabel('Review count');
    await rating.fill('8.7');await reviews.fill(count);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/operations/reputation/hostelworld',page.getByRole('button',{name:'Save snapshot'}));
      await page.reload();
      const saved=await owner.request.get('/api/operations/reputation/hostelworld');assert(saved.ok());
      const rows=(await saved.json()).history.filter(row=>row.reviewCount===Number(count)&&row.rating===8.7);
      assert.equal(rows.length,1);
      await rating.fill('9.1');await reviews.fill('123');
      await page.reload();await expect(rating).toHaveValue('9.1');await expect(reviews).toHaveValue('123');
    };
  });
  // Capacity is now read-only. Retain the old form test for writable
  // baselines, and verify a read-only release cannot re-enable it.
  const capacityRead=await owner.request.get('/api/operations/capacity');
  assert(capacityRead.ok());assert.equal(capacityRead.headers()['x-inspection-preview'],baseline);
  const capacityPayload=await capacityRead.json();
  const readOnly=body=>body.ok===true&&body.actionAccess?.canResolve===false&&body.actionAccess?.canVerify===false;
  if(readOnly(capacityPayload)){
    assert.deepEqual(capacityPayload.controls,[]);
    const check=await owner.newPage();
    try{
      const response=check.waitForResponse(r=>new URL(r.url()).pathname==='/api/operations/capacity'&&r.request().method()==='GET');
      await check.goto('/operations/capacity');assert((await response).ok());
      await expect(check.getByRole('heading',{name:'Capacity control'})).toBeVisible();
      await expect(check.getByRole('button',{name:/Record resolution|Update resolution/})).toHaveCount(0);
    }finally{await check.close();}
  }else await draft('Capacity resolution',owner,'/operations/capacity',async page=>{
    const row=page;
    await row.getByRole('button',{name:'Record resolution'}).first().click();
    const note=row.getByLabel('Evidence / note').first();
    const outcome=row.getByLabel('Confirmed outcome').first();
    await outcome.selectOption('OTHER_CONFIRMED');
    const originalNote='Confirmed exact units for the synthetic arrival '+run;
    await note.fill(originalNote);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/operations/capacity',row.getByRole('button',{name:'Submit for verification'}));
      const saved=await owner.request.get('/api/operations/capacity');assert(saved.ok());
      const matches=(await saved.json()).controls.filter(r=>r.record.signalId==='synthetic-capacity-'+run);
      assert.equal(matches.length,1);assert.equal(matches[0].record.resolutionItems.length,1);
      assert.equal(matches[0].record.resolutionItems[0].note,originalNote);
      const edit=page.getByRole('button',{name:'Update resolution'}).first();
      await page.reload();await edit.click();
      const updated=page.getByLabel('Evidence / note').first();
      await updated.fill('Synthetic correction '+run);
      await page.reload();await edit.click();
      await expect(updated).toHaveValue('Synthetic correction '+run);
    };
  });
  await draft('Monthly operating budget',owner,'/operations/money?tab=budget',async page=>{
    const form=page.getByRole('form',{name:/^Set Hostel Operating/i});
    const reason='Synthetic budget '+run;
    await form.getByLabel('Budget amount (MXN)').fill('1950');
    await form.getByLabel('Change reason').fill(reason);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/money/payments',form.getByRole('button',{name:'Save monthly budget'}));
      const saved=await owner.request.get('/api/money/payments');assert(saved.ok());
      const rows=(await saved.json()).budgets.flatMap(b=>b.history).filter(row=>row.reason===reason);
      assert.equal(rows.length,1);assert.equal(rows[0].amount,1950);
      await page.reload();await form.getByLabel('Budget amount (MXN)').fill('2100');await form.getByLabel('Change reason').fill('Revised '+run);
      await page.reload();await expect(form.getByLabel('Budget amount (MXN)')).toHaveValue('2100');await expect(form.getByLabel('Change reason')).toHaveValue('Revised '+run);
    };
  });
  for(const kind of ['DEBRIEF','RESULTS']){
    const id='REHEARSAL-'+kind+'-'+run;
    await draft('Event '+kind.toLowerCase(),owner,'/operations/events/'+id,async page=>{
      const panel=page.getByRole('region',{name:'Event results'});
      const notes=panel.getByLabel('Notes',{exact:true});
      const worked=panel.getByLabel('What worked?',{exact:true});
      await notes.fill(longText);await worked.fill('Welcome team '+run);
      if(kind==='RESULTS')await panel.getByLabel('Result notes',{exact:true}).fill('Service results '+run);
      return async (checkedSave,candidate)=>{
        const endpoint='/api/events/'+id+'/command';
        const submit=page.getByRole('button',{name:kind==='DEBRIEF'?'Save debrief only':'Save event results',exact:true});
        if(kind==='DEBRIEF'){
          let original;
          await page.route('**'+endpoint,async route=>{
            if(route.request().method()!=='PATCH'||original)return route.continue();
            const r=await route.fetch();assert.equal(r.headers()['x-inspection-preview'],candidate);
            assert(r.ok(),'The debrief must commit before its confirmation is interrupted');
            original=route.request().postDataJSON();assert(original.requestId);
            await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Synthetic interrupted confirmation'})});
          });
          const wait=page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname===endpoint);
          await submit.click();assert.equal((await wait).status(),503);
          await page.reload();await expect(notes).toHaveValue(longText);
          const confirmation=page.getByRole('button',{name:'Check whether it saved',exact:true});
          if(await confirmation.count())await confirmation.click();
          const duplicate=await owner.request.patch(endpoint,{headers:{origin:new URL(page.url()).origin},data:original});assert(duplicate.ok());
        }else await checkedSave(page,'PATCH',endpoint,submit);
        await page.reload();await expect(worked).toHaveValue('Welcome team '+run);await expect(notes).toHaveValue(longText);
        const stored=await owner.request.get('/api/shared/tools');assert(stored.ok());
        const plans=(await stored.json()).state.eventPlans.filter(row=>row.eventId===id);
        assert.equal(plans.length,1);assert.equal(plans[0].debrief.notes,longText);
        if(kind==='RESULTS')assert.equal(plans[0].performance.notes,'Service results '+run);
      };
    });
  }
  await draft('Maintenance repair step',owner,'/tools/maintenance',async page=>{
    const id='REHEARSAL-REPAIR-'+run;
    const panel=page.getByRole('region',{name:'Repair steps for Synthetic repair '+run});
    const action='Inspect and replace synthetic part '+run;
    await panel.getByRole('button',{name:'Add repair step'}).click();
    await panel.getByLabel('Action',{exact:true}).fill(action);
    await panel.getByLabel('Step owner').selectOption('REHEARSAL-PERSON-'+run);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/maintenance/'+id+'/steps',panel.getByRole('button',{name:'Save step'}));
      await page.reload();
      const saved=await owner.request.get('/api/shared/tools');assert(saved.ok());
      const work=(await saved.json()).state.maintenanceTickets.find(row=>row.id===id).workSteps;
      assert.equal(work.steps.filter(step=>step.action===action).length,1);
      assert.equal(work.history.filter(entry=>entry.type==='ADD').length,1);
      await panel.getByRole('button',{name:'Add repair step'}).click();
      await panel.getByLabel('Action',{exact:true}).fill('Follow up '+run);
      await panel.getByLabel('Step owner').selectOption('REHEARSAL-PERSON-'+run);
      await page.reload();
      await expect(panel.getByLabel('Action',{exact:true})).toHaveValue('Follow up '+run);
      await expect(panel.getByLabel('Step owner')).toHaveValue('REHEARSAL-PERSON-'+run);
    };
  });
  for(const action of ['schedule','paid','evidence']){
    await draft('Payment '+action,owner,'/operations/money?tab=payments',async page=>{
      const id='REHEARSAL-PAY-'+action+'-'+run;
      const row=page.locator('.row').filter({has:page.getByRole('region',{name:'Review and payment for '+id,exact:true})});
      const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const ref='Synthetic confirmation '+run;
      async function open(){
        if(action==='paid')return row.getByRole('form',{name:'Record payment '+id,exact:true});
        const details=row.locator('details').filter({has:page.locator('summary').filter({hasText:action==='schedule'?'Set or update intended payment date':'Payment history and supporting references'})}).first();
        if(!await details.evaluate(el=>el.open))await details.locator('summary').first().click();
        return action==='schedule'?details.getByRole('form',{name:'Intended payment date '+id,exact:true}):details.locator('form').filter({has:page.getByRole('button',{name:'Add supporting reference'})});
      }
      const form=await open();
      if(action==='schedule')await form.locator('[name=scheduledPaymentDate]').fill(date);
      else{
        await form.locator('[name=reference]').fill(ref);
        await form.locator('[name=note]').fill('Synthetic payment evidence '+run);
        if(action==='paid')await form.locator('[name=paidDate]').fill(date);
      }
      const refreshed=await page.reload();assert.equal(await refreshed.headerValue('x-inspection-preview'),baseline);
      const restored=await open();
      await expect(restored.locator(action==='schedule'?'[name=scheduledPaymentDate]':'[name=reference]')).toHaveValue(action==='schedule'?date:ref);
      return async checkedSave=>{
        const label={paid:'Record paid',evidence:'Add supporting reference',schedule:'Save intended date'}[action];
        await checkedSave(page,'POST','/api/money/payments',restored.getByRole('button',{name:label,exact:true}));
        const response=await owner.request.get('/api/money/payments');assert(response.ok());
        const record=(await response.json()).payments.find(p=>p.id===id);assert(record);
        const type={paid:'RECORD_PAYMENT',schedule:'SCHEDULE',evidence:'ADD_EVIDENCE'}[action];
        assert.equal(record.history.filter(entry=>entry.action===type).length,1);
        if(action==='schedule')assert.equal(record.scheduledPaymentDate,date);
        else{assert.equal(record.evidence.filter(entry=>entry.reference===ref).length,1);if(action==='paid')assert.equal(record.paidAmount,20);}
      };
    });
  }
  for(const kind of ['checklists','standards']){
    await draft(kind==='checklists'?'Checklist item authoring':'Operating Standard edit',owner,'/tools/'+kind,async page=>{
      const id=(kind==='checklists'?'CHECKLIST-':'STANDARD-')+run;
      await page.getByRole('button',{name:new RegExp('Synthetic shift '+run)}).click();
      const form=page.locator('form').filter({has:page.getByRole('button',{name:'Add item to draft'})});
      const note=page.locator('.builder-section').filter({has:page.getByRole('heading',{name:'Version note'})}).getByRole('textbox');
      if(kind==='checklists'){
        await form.locator('[name=task]').fill('Synthetic shift check '+run);
        await form.locator('[name=outcome]').fill('Every entry retained');
        await form.locator('[name=criteria]').fill(longText);
      }else await note.fill('Confirmed standard '+run);
      return async checkedSave=>{
        const submit=kind==='checklists'?form.getByRole('button',{name:'Add item to draft'}):page.getByRole('button',{name:'Save changes',exact:true});
        await checkedSave(page,'PUT','/api/shared/tools',submit);
        await page.reload();
        const response=await owner.request.get('/api/shared/tools');assert(response.ok());
        const records=(await response.json()).state[kind].filter(item=>item.id===id);
        assert.equal(records.length,1);
        if(kind==='checklists'){
          const items=records[0].items.filter(item=>item.task==='Synthetic shift check '+run);
          assert.equal(items.length,1);assert.deepEqual(items[0].criteria,longText.split('\n').map(line=>line.trim()));
        }else assert.equal(records[0].changeNote,'Confirmed standard '+run);
      };
    });
  }
  await draft('House Physics proposal',owner,'/operations/physics',async page=>{
    const key='PHYS-PREVIEW-'+run.toUpperCase();
    const form=page.locator('form').filter({has:page.getByRole('button',{name:'Create draft proposition',exact:true})});
    const fields={key,domain:'Front Desk',title:'Synthetic shift note '+run,statement:longText,intendedState:'One record',openQuestion:'Did the full note survive?'};
    for(const [name,value] of Object.entries(fields))await form.locator('[name="'+name+'"]').fill(value);
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/physics/registry',form.getByRole('button',{name:'Create draft proposition'}));
      await expect(page.getByRole('status').filter({hasText:'Physics registry updated.'})).toBeVisible();
      await page.reload();
      const result=await owner.request.get('/api/physics/registry');assert(result.ok());
      const rows=(await result.json()).data.filter(row=>row.propositionKey===key);
      assert.equal(rows.length,1);assert.equal(rows[0].versions.length,1);
      const saved=rows[0].current;
      for(const field of ['domain','title','statement','openQuestion','intendedState'])assert.equal(saved[field],fields[field]);
    };
  });
  await draft('Roster shift hours',owner,'/tools/schedule',async page=>{
    const shiftId='REHEARSAL-SHIFT-'+run;
    const read=async()=>{
      const reply=await owner.request.get('/api/shared/tools');
      assert(reply.ok());
      return (await reply.json()).state.scheduleAssignments.filter(row=>row.id===shiftId);
    };
    const [initial]=await read();
    assert.equal(initial.end,'14:00');
    const nextWeek=page.getByRole('button',{name:'Next →',exact:true});
    const adjust=page.getByRole('button',{name:'Adjust FD Staff AM '+initial.date+' times',exact:true});
    await nextWeek.click();await adjust.click();
    const end=page.getByLabel('FD Staff AM '+initial.date+' end',{exact:true});
    await end.fill('13:30');
    return async checkedSave=>{
      await expect(end).toHaveValue('13:30');
      await end.focus();
      await checkedSave(page,'PATCH','/api/schedule',page.getByRole('heading',{name:'House schedule',exact:true}));
      await expect(page.getByRole('status').filter({hasText:'Occurrence times saved.'})).toBeVisible();
      await page.reload();await nextWeek.click();
      await expect(adjust).toHaveText('07:00–13:30');
      const final=await read();assert.equal(final.length,1);assert.equal(final[0].end,'13:30');
      assert.equal(final[0].start,initial.start);assert.equal(final[0].personId,initial.personId);
    };
  });
  await draft('Bar delivery receipt',roles.bar,'/operations/inventory',async page=>{
    const panel=page.getByRole('region',{name:'Weekly replenishment order'});
    const source=await page.request.get('/api/bar/replenishment?propertyId=8335835769864192');assert(source.ok(),'Authorized bar order read returned '+source.status());
    const snapshot=await source.json();
    assert.equal(snapshot.order?.status,'ORDERED','An outstanding synthetic order must be loaded');
    assert(snapshot.permissions.manage,'Synthetic Bar Manager must have their existing stock-count permission');
    const units=panel.getByLabel('Synthetic rehearsal supply received now');
    const note=panel.getByLabel('Delivery note');
    const message='Received synthetic bottles '+run;
    const seeded=snapshot.order.lines.find(row=>row.uuid==='synthetic-supply-'+run);
    assert.equal(seeded?.purchaseQuantity,8);
    try {
      await expect(panel).toBeVisible();
      const selected=panel.getByLabel('Tuesday delivery');
      if(await selected.inputValue()!==snapshot.deliveryDate)await selected.fill(snapshot.deliveryDate);
      await panel.getByRole('button',{name:'Reload saved list'}).click();
      await units.fill('2');await note.fill(message);
    }catch(error){
      console.error('PREVIEW BAR SCREEN',JSON.stringify({path:new URL(page.url()).pathname,panel:await panel.count(),headings:(await page.getByRole('heading').allTextContents()).slice(0,8),feedback:(await page.getByRole('alert').allTextContents()).join(' ').slice(0,180),labels:await panel.locator('input').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')).filter(Boolean).slice(0,14))}));
      throw error;
    }
    const date=await panel.getByLabel('Tuesday delivery').inputValue();
    return async checkedSave=>{
      await checkedSave(page,'POST','/api/bar/replenishment',panel.getByRole('button',{name:'Save actual delivery'}));
      await page.reload();
      const read=await owner.request.get('/api/bar/replenishment?deliveryDate='+date);assert(read.ok());
      const rows=(await read.json()).order.history.filter(row=>row.type==='RECEIVE');
      assert.equal(rows.length,1);assert.equal(rows[0].note,message);assert.equal(rows[0].quantities['synthetic-supply-'+run],2);
      await units.fill('3');await note.fill('Second delivery '+run);
      await page.reload();
      await expect(units).toHaveValue('3');await expect(note).toHaveValue('Second delivery '+run);
    };
  });
  return async candidate=>{
    if(readOnly(capacityPayload)){
      const read=await owner.request.get('/api/operations/capacity');assert(read.ok());
      assert.equal(read.headers()['x-inspection-preview'],candidate);
      const body=await read.json();assert(readOnly(body));assert.deepEqual(body.controls,[]);
      console.log('READ ONLY VERIFIED: Capacity control');
    }
    async function checkedSave(page,method,path,button) {
      const matching = r=>r.request().method()===method && new URL(r.url()).pathname===path;
      const submit=async()=>{
        await expect(button).toBeEnabled({timeout:20000});
        try{
          const start=Date.now();
          const [reply]=await Promise.all([page.waitForResponse(matching,{timeout:18000}),button.click()]);
          await reply.finished();
          console.log('SYNTHETIC SAVE MS',method,path,reply.status(),Date.now()-start);
          return reply;
        }
        catch(error){
          const feedback=await page.getByRole('alert').allTextContents();
          const invalid=await page.locator('form :invalid').evaluateAll(nodes=>nodes.map(el=>el.name||el.type).filter(Boolean));
          console.log('PREVIEW SAVE FEEDBACK:',new URL(page.url()).pathname,feedback.join(' ').slice(0,320),'invalid fields:',invalid);
          throw error;
        }
      };
      const paymentForm=path==='/api/money/payments'?button.locator('xpath=ancestor::form[1]'):null;
      const paymentFields=paymentForm?await paymentForm.evaluate(node=>Object.fromEntries(new FormData(node))):null;
      const exceptionForm=path==='/api/shared/house'?page.locator('.action-drawer form'):null;
      const originalException=exceptionForm?await exceptionForm.evaluate(node=>Object.fromEntries(new FormData(node))):null;
      let response=await submit();
      if(response.status()===409&&exceptionForm){
        await expect(exceptionForm.getByRole('alert')).toBeVisible();
        await page.reload();
        await page.getByRole('button',{name:'+ Exception',exact:true}).click();
        await expect(exceptionForm.locator('[name=title]')).toHaveValue(originalException.title);
        await expect(page.locator('.topbar')).toContainText('SYNCED',{timeout:30000});
        assert.deepEqual(await exceptionForm.evaluate(node=>Object.fromEntries(new FormData(node))),originalException,'Exception conflict must retain every field');
        response=await submit();
      }
      if(response.status()===409&&paymentForm){
        await expect(page.getByRole('alert').first()).toBeVisible();
        assert.deepEqual(await paymentForm.evaluate(node=>Object.fromEntries(new FormData(node))),paymentFields,'Conflict must preserve the complete payment request');
        response=await submit();
      }
      if(response.status()===409&&path==='/api/shared/tools'&&new URL(page.url()).pathname==='/tools/standards'){
        const note=page.locator('.builder-section').filter({has:page.getByRole('heading',{name:'Version note'})}).getByRole('textbox');
        const original='Confirmed standard '+run;
        await expect(note).toHaveValue(original);
        await page.reload();
        await page.getByRole('button',{name:new RegExp('Synthetic shift '+run)}).click();
        await expect(note).toHaveValue(original);
        response=await submit();
      }
      if(response.status()===409 && path==='/api/shared/tools' && new URL(page.url()).pathname==='/tools/calendar'){
        const form=page.getByRole('form',{name:'Create calendar object'});
        await expect(form.getByRole('alert')).toBeVisible();
        const original=await form.evaluate(node=>Object.fromEntries(new FormData(node)));
        await page.reload();
        await expect(form.locator('[name=title]')).toHaveValue(original.title);
        assert.deepEqual(await form.evaluate(node=>Object.fromEntries(new FormData(node))),original,'Calendar retry retains every original field');
        response=await submit();
      }
      assert.equal(await response.headerValue('x-inspection-preview'),candidate,'Save must reach the candidate deployment for '+path);
      if(!response.ok()){const body=await response.json().catch(()=>({}));throw Error('Save returned '+response.status()+' '+String(body.error||'').slice(0,200));}
      const replay=await page.request.fetch(response.url(),{method,headers:{origin:new URL(response.url()).origin,'content-type':response.request().headers()['content-type']||'application/json',...Object.fromEntries(Object.entries(response.request().headers()).filter(([k])=>k.startsWith('x-houseos-')))},data:response.request().postDataBuffer(),maxRedirects:0});
      assert.equal(replay.headers()['x-inspection-preview'],candidate);
      assert(replay.ok()||replay.status()===409,'Repeat submit returned '+replay.status()+' for '+path);
      console.log('DUPLICATE SUBMIT CHECK:',path,replay.status());
    }
    for (const {name,page,tab,exercise} of entries) {
      try { await tab.send('Page.setWebLifecycleState',{state:'active'}); await exercise(checkedSave,candidate); console.log('OLD TAB SAVE AND REOPEN PASSED:',name); }
      catch(error) {
        console.error('SAVE FAILED',name,error.name,failureMessage(error));
        failures.push(name);
      } finally { await page.close(); }
    }
    await checkDepartureRetries(owner.request,'TEST-GUEST-'+run,'x-inspection-preview',candidate);
    console.log('Departure contact concurrent, intentional repeat and old-client retry checks passed');
    assert.deepEqual(failures,[],'One or more staff saves could not be verified');
  };
}
