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
      assert.equal(await response.headerValue('x-inspection-preview'),baseline);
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
      assert.equal(plans.length,1);
      assert.equal(plans[0].intention,longText);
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
      await expect(page.getByRole('region',{name:'Saved expenses'}).getByText(text,{exact:true})).toHaveCount(1);
      const canonical=await owner.request.get('/api/money/expenses');
      assert(canonical.ok());
      const matches=(await canonical.json()).summary.rows.filter(row=>row.description===text);
      assert.equal(matches.length,1);
      assert.equal(matches[0].amount,12.34);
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
      const [response]=await Promise.all([page.waitForResponse(matching,{timeout:25000}),button.click()]);
      assert.equal(await response.headerValue('x-inspection-preview'),candidate);
      assert(response.ok(),'Save returned '+response.status());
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
