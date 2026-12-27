import {test,expect} from '@playwright/test';
import {appendFileSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';

const inventory=readFileSync(process.env.HOUSEOS_LOCAL_FORM_INVENTORY,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const repeatedShell=new Set(['+ Cash expense','+ Payment','+ Maintenance','+ Request','+ Guest issue','+ Exception']);
const scenarios=new Map();
for(const {path,results} of inventory) {
  const baseline=results.find(r=>r.entry===null)?.fields||[];
  for(const {entry,fields} of results){
    const names=entry?fields.filter(n=>!baseline.includes(n)):fields;
    if(!names.length)continue;
    const key=JSON.stringify([repeatedShell.has(entry)?'shared':path,entry,names]);
    if(!scenarios.has(key))scenarios.set(key,{path,entry,names});
  }
}
for(const {path,entry,names} of scenarios.values()){
  test(path+' '+(entry||'visible form')+' · '+names.join(', '),async({page,baseURL})=>{
    expect(new URL(baseURL).origin).toBe('http://127.0.0.1:' + (process.env.HOUSEOS_REHEARSAL_PORT || '3000'));
    let response=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Owner',pin:'2468'}});
    if(response.status()===409)response=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
    const token=response.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
    expect(token).toBeTruthy();
    await page.context().addCookies([{url:baseURL,name:'houseos_session',value:token,httpOnly:true,sameSite:'Lax'}]);
    await page.route('**/*',route=>new URL(route.request().url()).origin===baseURL&&
      ['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
    const initial=await page.goto(path);
    expect(await initial.headerValue('x-local-rehearsal-version')).toBe('old');
    await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();
    const opener=entry?page.getByRole('button',{name:entry,exact:true}).first():null;
    if(opener)await opener.click({timeout:5000});
    const fields=page.locator('textarea:visible:not(:disabled):not([readonly]), input:visible:not(:disabled):not([readonly]):is(:not([type]),[type=text],[type=number])');
    const probes=[];
    for(const field of await fields.all()){
      const meta=await field.evaluate(el=>({name:el.name||el.getAttribute('aria-label')||el.labels?.[0]?.textContent?.trim()||el.placeholder,
        type:el.type,max:el.maxLength}));
      if(!names.includes(meta.name))continue;
      const value=meta.type==='number'?String(73+probes.length):('Synthetic shift draft '+meta.name+' ').repeat(4).slice(0,meta.max>0?meta.max:180).trim();
      await field.fill(value);
      expect(await field.inputValue()).toBe(value);
      probes.push({field:meta.name,value});
    }
    expect(probes.length,'draft inputs exercised').toBeGreaterThan(0);
    const cutover=await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}});
    expect(cutover.status()).toBe(204);
    const next=await page.reload();
    expect(await next.headerValue('x-local-rehearsal-version')).toBe('candidate');
    await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();
    if(opener && await opener.isVisible() && !await page.getByRole('dialog').count())await opener.click();
    const values=await fields.evaluateAll(nodes=>nodes.map(el=>el.value));
    const missing=probes.filter(p=>!values.includes(p.value)).map(p=>p.field);
    appendFileSync(join(dirname(process.env.HOUSEOS_DB_PATH),'discovered-draft-results.jsonl'),
      JSON.stringify({path,entry,checked:probes.map(p=>p.field),missing})+'\n');
    expect(missing,'unfinished entries after reopening the editor').toEqual([]);
  });
}
