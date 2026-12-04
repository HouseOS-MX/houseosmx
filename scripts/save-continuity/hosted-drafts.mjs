import assert from 'node:assert/strict';
import {expect} from '@playwright/test';

// Each edit stays in the same authenticated browser tab through the deployment.
// The return trip never retypes a value and these scenarios never submit a record.
export async function prepareDraftChecks(owner, run, baseline) {
 const page=await owner.newPage();
 const failures=[];
 const checks=[];
 async function open(path,marker){
  const response=await page.goto(path,{waitUntil:'domcontentloaded'});
  assert.equal(await response.headerValue('x-inspection-preview'),marker);
  await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();
 }
 const named=(parent,name)=>parent.locator('[name="'+name+'"]');
 const quick=label=>async()=>{
  await page.getByRole('button',{name:label,exact:true}).click();
  return page.locator('.action-drawer');
 };
 const scenarios=[
  ['Reception cash','/app',quick('+ Cash'),['title','detail']],
  ['Reception exception','/app',quick('+ Exception'),['title','deadline','detail']],
  ['Guest request','/app',quick('+ Request'),['label:What is the guest requesting?']],
  ['Guest complaint','/app',async()=>{await page.getByRole('button',{name:'+ Guest complaint / request',exact:true}).click();return page.getByRole('dialog',{name:'Log guest complaint or request'});},['label:What happened / what is requested']],
  ['Event intake','/operations/events',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Create Event draft',exact:true})}),['title','location','owner']],
  ['Maintenance intake','/tools/maintenance',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Create maintenance ticket',exact:true})}),['title','area','detail']],
  ['Staff profile','/tools/people',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Create person',exact:true})}),['name','availability','notes']],
  ['Checklist item','/tools/checklists',async()=>page.locator('form').filter({has:page.getByRole('button',{name:'Add item to draft',exact:true})}),['task','outcome','criteria','condition']],
  ['Expense draft','/operations/money/expenses',async()=>{await page.getByRole('button',{name:'+ Actual expense',exact:true}).click();return page.getByRole('form',{name:'Actual expense editor'});},['description']],
  ['Payment draft','/operations/money?tab=payments',async()=>{await page.getByRole('button',{name:'+ Payment request',exact:true}).click();return page.getByRole('form',{name:'Payment request form'});},['vendor','purpose']],
 ];
 for(const [name,path,editor,fields] of scenarios){
  const visit=async(marker,fill)=>{
   await open(path,marker);
   const form=await editor();
   for(const field of fields){
    const target=field.startsWith('label:')?form.getByLabel(field.slice(6),{exact:false}):named(form,field);
    const value='Synthetic '+run+' '+field+' '+name;
    if(fill)await target.fill(value,{timeout:10000});
    await expect(target).toHaveValue(value,{timeout:10000});
   }
  };
  try{await visit(baseline,true);checks.push([name,visit]);}
  catch{console.log('DRAFT ENTRY UNVERIFIED:',name);failures.push(name);}
 }
 return async candidate=>{
  for(const [name,visit] of checks){
   try{await visit(candidate,false);console.log('DRAFT REOPEN PASSED:',name);}
   catch{console.log('DRAFT REOPEN FAILED:',name);failures.push(name);}
  }
  await page.close();
  assert.deepEqual(failures,[],'Draft coverage incomplete');
 };
}
