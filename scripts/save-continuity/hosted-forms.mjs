import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

export async function prepareStaffSaves({owner,desk,run,baseline}) {
  const eventId = 'REHEARSAL-EVENT-'+run;
  const longText = ('Synthetic release '+run+' · welcome team\n').repeat(18).trim();
  const entries = [];
  const failures = [];
  async function draft(name, context, path, setup) {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    try {
      const response = await page.goto(path);
      assert.equal(await response.headerValue('x-inspection-preview'),baseline,'Draft page must come from the baseline deployment');
      const exercise = await setup(page);
      entries.push({name, page, exercise});
    } catch (error) {
      console.error('DRAFT FAILED', name, error.name, String(error.message).split('\n')[0].slice(0,180));
      failures.push(name);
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
  return async candidate=>{
    async function checkedSave(page,method,path,button) {
      const matching = r=>r.request().method()===method && new URL(r.url()).pathname===path;
      const submit=async()=>{
        await expect(button).toBeEnabled({timeout:20000});
        try{const [reply]=await Promise.all([page.waitForResponse(matching,{timeout:18000}),button.click()]);return reply;}
        catch(error){
          const feedback=await page.getByRole('alert').allTextContents();
          const invalid=await page.locator('form :invalid').evaluateAll(nodes=>nodes.map(el=>el.name||el.type).filter(Boolean));
          console.log('PREVIEW SAVE FEEDBACK:',new URL(page.url()).pathname,feedback.join(' ').slice(0,320),'invalid fields:',invalid);
          throw error;
        }
      };
      let response=await submit();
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
      assert(response.ok(),'Save returned '+response.status());
      const replay=await page.request.fetch(response.url(),{method,headers:{'content-type':response.request().headers()['content-type']||'application/json',...Object.fromEntries(Object.entries(response.request().headers()).filter(([k])=>k.startsWith('x-houseos-')))},data:response.request().postDataBuffer(),maxRedirects:0});
      assert.equal(replay.headers()['x-inspection-preview'],candidate);
      assert(replay.ok()||replay.status()===409,'Repeat submit returned '+replay.status()+' for '+path);
      console.log('DUPLICATE SUBMIT CHECK:',path,replay.status());
    }
    for (const {name,exercise} of entries) {
      try { await exercise(checkedSave); console.log('OLD TAB SAVE AND REOPEN PASSED:',name); }
      catch(error) {
        console.error('SAVE FAILED',name,error.name,String(error.message).split('\n')[0].slice(0,180));
        failures.push(name);
      }
    }
    assert.deepEqual(failures,[],'One or more staff saves could not be verified');
  };
}
