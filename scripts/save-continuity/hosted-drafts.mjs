import assert from 'node:assert/strict';
import {expect} from '@playwright/test';

// Each edit stays in the same authenticated browser tab through the deployment.
// The return trip never retypes a value and these scenarios never submit a record.
export async function prepareDraftChecks(owner, run, baseline, header='x-inspection-preview') {
 const page=await owner.newPage();
 page.setDefaultTimeout(15000);
 const failures=[];
 const checks=[];
 async function open(path,marker){
  // A read from the preview alias can still reach the previous deployment during cutover.
  // Wait only on document reads, before touching any inputs. Never retry a write here.
  await expect(async()=>{
   const response=await page.goto(path,{waitUntil:'domcontentloaded'});
   assert.equal(await response?.headerValue(header),marker,'Unexpected deployment for '+path);
  }).toPass({timeout:20000,intervals:[500,1500,3000]});
  await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();
 }
 const named=(parent,name)=>parent.locator('[name="'+name+'"]');
 const quick=label=>async()=>{
  await page.getByRole('button',{name:label,exact:true}).click();
  return page.locator('.action-drawer');
 };
 const scenarios=[
  ['Cash expense','/app',async()=>{await page.getByRole('button',{name:'+ Cash expense',exact:true}).click();return page.getByRole('form',{name:'Cash expense',exact:true});},['label:Description','label:Supplier']],
  ['Reception exception','/app',quick('+ Exception'),['title','deadline','detail']],
  ['Guest request','/app',quick('+ Request'),['placeholder:What is the guest requesting?']],
  ['Guest complaint','/app',async()=>{await page.getByRole('button',{name:'+ Guest complaint / request',exact:true}).click();return page.getByRole('dialog',{name:'Log guest complaint or request'});},['label:What happened / what is requested']],
  ['Event intake','/operations/events',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Create Event draft',exact:true})}),['title','location','owner']],
  ['Maintenance intake','/tools/maintenance',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Create maintenance ticket',exact:true})}),['title','area','detail']],
  ['Staff profile','/tools/people',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Create person',exact:true})}),['name','availability','notes']],
  ['Staff file','/tools/people',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Add record',exact:true})}),['title','detail']],
  ['Checklist item','/tools/checklists',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Add item to draft',exact:true})}),['task','outcome','criteria','condition']],
  ['Expense draft','/operations/money/expenses',async()=>{await page.getByRole('button',{name:'+ Actual expense',exact:true}).click();return page.getByRole('form',{name:'Actual expense editor'});},['description']],
  ['Payment draft','/app',quick('+ Payment'),['vendor','purpose']],
 ];
 for(const [name,path,editor,fields] of scenarios){
  const visit=async(marker,fill)=>{
   await open(path,marker);
   // Earlier versions display seed templates before the saved library arrives.
   // Always exercise the same saved checklist across both releases.
   if(name==='Checklist item')await page.getByRole('button',{name:new RegExp('Synthetic shift '+run)}).click();
   const form=await editor();
   for(const field of fields){
    const target=field.startsWith('placeholder:')?form.getByPlaceholder(field.slice(12),{exact:true}):field.startsWith('label:')?form.getByLabel(field.slice(6),{exact:false}):named(form,field);
    const value='Synthetic '+run+' '+field+' '+name;
    if(fill)await target.fill(value,{timeout:10000});
    await expect(target).toHaveValue(value,{timeout:10000});
   }
  };
  try{await visit(baseline,true);console.log('DRAFT ENTERED:',name);checks.push([name,visit]);}
  catch(error){console.log('DRAFT ENTRY UNVERIFIED:',name,String(error.message).split('\n').slice(0,3).join(' ').slice(0,230));failures.push(name);}
 }
 return async (candidate,switchToCandidate)=>{
  if(switchToCandidate)await switchToCandidate(page);
  for(const [name,visit] of checks){
   try{await visit(candidate,false);console.log('DRAFT REOPEN PASSED:',name);}
   catch(error){console.log('DRAFT REOPEN FAILED:',name,String(error.message).split('\n').slice(0,3).join(' ').slice(0,230));failures.push(name);}
  }
  await page.close();
  assert.deepEqual(failures,[],'Draft coverage incomplete');
 };
}
