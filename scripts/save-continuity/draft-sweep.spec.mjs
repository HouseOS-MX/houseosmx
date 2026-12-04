import {test, expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {dirname,join} from 'node:path';

// Probe draft recovery on visible staff forms, without submitting the form or
// assuming that a search field is staff work. Other roles, dynamically selected
// records, and dialogs that need special fixtures remain explicit coverage gaps.
const paths=execFileSync('git',['ls-files','src/app/**/page.tsx'],{encoding:'utf8'}).trim().split(/\r?\n/);
const trace = () => join(dirname(process.env.HOUSEOS_DB_PATH),'draft-recovery.jsonl');
const log = record => appendFileSync(trace(),JSON.stringify(record)+'\n');
const saveLabels=/save|submit|create|publish|record|add|upload|log |confirm/i;
for(const file of paths) {
  const path=file.slice(7,-9);
  if(path.includes('[')) continue;
  test('draft recovery on '+path, async ({page,baseURL})=>{
    expect(baseURL).toBe('http://127.0.0.1:3000');
    let auth=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Owner',pin:'2468'}});
    if(auth.status()===409)auth=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
    expect(auth.ok()).toBe(true);
    const first=await page.goto(path);
    expect(await first.headerValue('x-local-rehearsal-version')).toBe('old');
    await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();
    // Record a draft before any changes reach the application server.
    await page.route('**/api/**', route=>['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
    let reopen;
    if(path==='/operations/money/expenses')reopen=page.getByRole('button',{name:'+ Actual expense',exact:true});
    if(reopen && await reopen.isVisible() && await reopen.isEnabled())await reopen.click();
    const forms=page.locator('form:visible');
    const count=await forms.count();
    const probes=[];
    for(let i=0;i<count;i++){
      const form=forms.nth(i);
      if(!(await form.getByRole('button',{name:saveLabels}).count()))continue;
      const fields=form.locator('textarea:visible:not(:disabled):not([readonly]), input:visible:not(:disabled):not([readonly]):is([type=text],:not([type]))');
      const n=await fields.count();
      for(let j=0;j<n;j++){
        const field=fields.nth(j);
        const facts=await field.evaluate(el=>({name:el.name||el.getAttribute('aria-label')||el.placeholder||el.labels?.[0]?.textContent?.trim()||'',max:el.maxLength}));
        if(/password|passcode|secret|email|search|filter|code|pin|phone/i.test(facts.name))continue;
        const value=('Synthetic draft '+i+' '+j+' '+path+' ').repeat(4).slice(0,facts.max>0?facts.max:180);
        await field.fill(value);
        if(await field.inputValue()===value)probes.push({label:facts.name,form:i,field:j,value});
      }
    }
    if(!probes.length){
      log({path,status:'NO_VISIBLE_TEXT_DRAFT_EXERCISED'});
      test.skip(true,'No editable text fields in a visible staff save form were exercised');
    }
    // A rebuild need not reload a tab. This separate boundary tests what a
    // staff member retains if they do reload after a degraded status.
    const switched=await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}});
    expect(switched.status()).toBe(204);
    const next=await page.reload();
    expect(await next.headerValue('x-local-rehearsal-version')).toBe('candidate');
    await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();
    if(reopen && await reopen.isVisible() && await reopen.isEnabled())await reopen.click();
    const missing=[];
    for(const probe of probes) {
      try {
        await expect.poll(()=>page.locator('input,textarea').evaluateAll((els,v)=>els.some(el=>el.value===v),probe.value),{timeout:2500}).toBe(true);
        log({path,field:probe.label,status:'RETAINED_AFTER_RELOAD'});
      } catch {
        log({path,field:probe.label,status:'MISSING_AFTER_RELOAD'});
        missing.push(probe.label||('form '+probe.form+' field '+probe.field));
      }
    }
    expect(missing,'unfinished fields missing after reload').toEqual([]);
  });
}
