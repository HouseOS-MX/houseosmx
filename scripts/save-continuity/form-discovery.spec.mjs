import {test, expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {dirname,join} from 'node:path';

const paths=execFileSync('git',['ls-files','src/app/**/page.tsx'],{encoding:'utf8'}).trim().split(/\r?\n/)
  .map(file=>file.slice(7,-9)).filter(path=>!path.includes('['));
const file=()=>join(dirname(process.env.HOUSEOS_DB_PATH),'form-discovery.jsonl');
const saveAction=/^(save|submit|publish|send|create|add|record|log|update|confirm|request|apply)\b/i;
const openAction=/^(\+\s*\S|new\b|edit(?:$|\s)|log (?:complaint|incident)|record (?:restoration|outcome)|start (?:brief|draft))/i;
const fields='textarea:visible:not(:disabled):not([readonly]), input:visible:not(:disabled):not([readonly]):is(:not([type]),[type=text],[type=number])';

async function editors(page) {
  const found=await page.locator(fields).evaluateAll(nodes=>nodes.map(el=>{
      let box=el.closest('form, [role=dialog], article, section, .card');
      if(!box)return null;
      const buttons=[...box.querySelectorAll('button')].map(b=>b.textContent.trim());
      const label=el.name||el.getAttribute('aria-label')||el.labels?.[0]?.textContent?.trim()||el.placeholder;
      if(!label||/password|pin|phone|passcode|secret|email|search|filter|code/i.test(label))return null;
      return {label,type:el.type,max:el.maxLength,buttons};
    }));
  return found.filter(meta=>meta&&meta.buttons.some(b=>saveAction.test(b)));
}

for(const path of paths){
  test('discover staff editors '+path,async({page,baseURL})=>{
    test.setTimeout(180000);
    expect(new URL(baseURL).origin).toBe('http://127.0.0.1:' + (process.env.HOUSEOS_REHEARSAL_PORT || '3000'));
    let auth=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Owner',pin:'2468'}});
    if(auth.status()===409)auth=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
    expect(auth.ok()).toBe(true);
    const token=auth.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
    expect(token).toBeTruthy();
    await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
    // The local proxy also runs both Next servers without provider credentials.
    await page.route('**/*',route=>{
      const req=route.request();
      return new URL(req.url()).origin===baseURL&&['GET','HEAD'].includes(req.method())?route.continue():route.abort();
    });
    const open=async()=>{await page.goto(path,{waitUntil:'domcontentloaded',timeout:12000});await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible()};
    await open();
    const shell=new Set(['+ Cash expense','+ Payment','+ Maintenance','+ Request','+ Guest issue','+ Exception']);
    const buttons=[...new Set((await page.getByRole('button').allTextContents()).map(s=>s.trim()).filter(s=>openAction.test(s)&&(path==='/app'||!shell.has(s))))];
    const results=[];
    for(const entry of [null,...buttons]){
      if(entry){
        await open();
        const button=page.getByRole('button',{name:entry,exact:true}).first();
        if(!await button.isVisible()||!await button.isEnabled())continue;
        try{await button.click({timeout:1700})}catch{continue}
      }
      const inputs=await editors(page);
      results.push({entry,fields:[...new Set(inputs.map(f=>f.label))]});
    }
    appendFileSync(file(),JSON.stringify({path,results})+'\n');
  });
}
