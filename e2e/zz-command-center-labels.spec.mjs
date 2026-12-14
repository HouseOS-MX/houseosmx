import {test,expect} from '@playwright/test';

test('Legacy bookmarks lead to Deeper House, which preserves bed facts and keeps sequence diagnostics behind details',async({page})=>{
 const login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});expect(login.ok()).toBeTruthy();
 const item={id:'SYNTHETIC-QUEUE-BED',requirementId:'SYNTHETIC-QUEUE-BED',observation:'Room 03 · Ceiba · Bed 2 needs turnover',requiredOutcome:'Physically clean, inspect and verify the bed before arrival',owner:'Cleaning',deadline:'14:00',priority:'HIGH',operatingMode:'DEVELOPMENT',sequence:{class:'RECOVER',label:'Recover readiness',reason:'Synthetic sequence diagnostic'},coverage:{state:'COVERAGE_UNCONFIRMED',reason:'Synthetic coverage diagnostic'},source:'HOUSEKEEPING',response:{breach:'NONE'},management:{level:'NONE',source:'NONE',reason:'Synthetic management diagnostic',contributors:[]},policySource:'OPERATING_POLICY',escalation:{level:'NONE',reason:'Synthetic escalation diagnostic',notify:[]}};
 let reads=0,posts=0;
 await page.route('**/api/control/queue',route=>{if(route.request().method()!=='GET')posts++;else reads++;return route.fulfill({json:{ok:true,operatingMode:'DEVELOPMENT',readiness:'READY',items:[item],counts:{open:1,managementIntervention:0,ownerCoverageIssues:0,observedResponseBreached:0}}})});
 await page.goto('/operations');
 await expect(page).toHaveURL(/\/operations\/automation$/);
 await page.getByText('Escalations & requirement details',{exact:true}).click();
 const row=page.locator('.row').filter({hasText:item.observation});
 await expect(row.getByText(item.observation,{exact:true})).toBeVisible();
 await expect(row.getByText(item.requiredOutcome,{exact:true})).toBeVisible();
 await expect(row.getByText('Priority:',{exact:true})).toBeVisible();
 await expect(row.getByText('Responsible:',{exact:true})).toBeVisible();
 await expect(row.getByText('Due:',{exact:true})).toBeVisible();
 await expect(row.locator('details small')).not.toBeVisible();
 await row.getByText('Why this needs attention · source and policy',{exact:true}).click();
 await expect(row.locator('details small')).toBeVisible();
 await expect(row.locator('details small')).toContainText('Synthetic sequence diagnostic');
 await expect(row.getByRole('link')).toHaveAttribute('href','/operations/requirements/SYNTHETIC-QUEUE-BED');
 await page.reload();await page.getByText("Escalations & requirement details",{exact:true}).click();await expect(row.getByText(item.observation,{exact:true})).toBeVisible();await expect(row.locator('details small')).not.toBeVisible();
 expect(reads).toBe(2);expect(posts).toBe(0);
});

test('Approvals keep all pending decisions visible and show a denied save without moving it into history',async({page})=>{
 const login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});expect(login.ok()).toBeTruthy();
 const approvals=Array.from({length:10},(_,i)=>({
  id:'request-'+i,requiredDecision:'Review request '+i,impact:'Check the request',recommendedAction:'Review',
  noDecisionConsequence:'Remain on hold',requestedBy:{name:'Desk'},requestedAt:'2026-12-01T16:00:00Z',
  currentAuthority:{label:'Owner'},status:i===9?'DECLINED':'PENDING',canAct:i===8,events:[]
 }));
 let writes=0;
 await page.route('**/api/approvals',route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{ok:true,approvals}});
  writes++;
  return route.fulfill({status:403,json:{ok:false,error:'Approval denied for this role.'}});
 });
 await page.goto('/operations/automation');
 const panel=page.getByRole('region',{name:'Approvals'});
 await expect(panel.getByText('9 waiting')).toBeVisible();
 await expect(panel.getByRole('button',{name:'Approve'})).toHaveCount(1);
 await panel.getByRole('button',{name:'Approve'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Continue'}).click();
 await expect(panel.getByText('Approval denied for this role.')).toBeVisible();
 await expect(panel.getByText('Review request 8')).toBeVisible();
 await panel.getByText('Decision history (1)').click();
 await expect(panel.getByText('Review request 9')).toBeVisible();
 expect(writes).toBe(1);
});
