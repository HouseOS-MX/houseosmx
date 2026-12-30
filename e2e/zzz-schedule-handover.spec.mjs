import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
const property='8335835769864192';
async function login(page,baseURL,userCode,pin){const r=await page.request.post('/api/auth/login',{data:{userCode,pin}});expect(r.ok(),await r.text()).toBe(true);const cookie=r.headers()['set-cookie'].match(/(?:^|,\s*)houseos_session=([^;]+)/);await page.context().addCookies([{name:'houseos_session',value:cookie[1],url:baseURL,httpOnly:true,sameSite:'Lax'}]);}
async function createStaff(owner,role,name){
 const users=await (await owner.request.get('/api/auth/users')).json(),userCode=users.nextUserCode;
 const created=await owner.request.post('/api/auth/users',{data:{displayName:name+' '+userCode,role,userCode,pin:'7755',permissions:'ROLE_DEFAULT',properties:[property]}});expect(created.ok(),await created.text()).toBe(true);const {user}=await created.json();
 const personResponse=await owner.request.post('/api/people',{data:{action:'CREATE',person:{name:user.displayName,primaryFunction:role==='Reception'?'Front Desk':'Maintenance',functions:[role==='Reception'?'Front Desk':'Maintenance']}}});expect(personResponse.ok(),await personResponse.text()).toBe(true);const {person}=await personResponse.json();
 const linked=await owner.request.post('/api/people',{data:{userId:user.id,personId:person.id}});expect(linked.ok(),await linked.text()).toBe(true);return {user,person};
}

test('Published shift, Operations cover and explicit acceptance survive reload',async({browser,page,baseURL})=>{
 const file=process.env.HOUSEOS_DB_PATH;
 expect(basename(dirname(file)).startsWith('houseos-e2e-')).toBe(true);
 const boot=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 expect([200,409]).toContain(boot.status());await login(page,baseURL,'01','2468');
 const from=await createStaff(page,'Reception','Outgoing'),to=await createStaff(page,'Reception','Next');
 const desk=randomUUID(),ops=randomUUID(),stamp=new Date().toISOString();
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City'}).format(new Date());
 const db=new DatabaseSync(file);
 await page.request.get('/api/handover?context=house');
 const state=JSON.parse(db.prepare("SELECT state_json FROM shared_documents WHERE scope='tools'").get().state_json);
 const prior=state.scheduleAssignments,publications=state.schedulePublications,standing=state.standingResponsibilityLinks;
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
 const save=()=>db.prepare("UPDATE shared_documents SET state_json=?,revision=revision+1 WHERE scope='tools'").run(JSON.stringify(state));
 const receiver=await browser.newContext({baseURL,viewport:{width:390,height:844}});
 try{
  state.schedulePublications={};state.standingResponsibilityLinks=[];
  state.scheduleAssignments=[{id:randomUUID(),date,start:hour<12?'00:00':'12:00',end:hour<12?'18:00':'04:00',function:'Night',position:'Night reception · '+date,personId:to.person.id,person:to.user.displayName,status:'PUBLISHED',location:'Desk'}];
  save();
  const insert=db.prepare("INSERT INTO houseos_requirements(id,requirement_key,property_id,source,source_ref,subject_type,subject_id,observation,required_outcome,priority,status,owner_function,assigned_person_id,policy_json,evidence_ids,created_at,updated_at) VALUES(?,?,?,'HANDOVER',?,'HANDOVER',?,?,'Confirm follow-up','HIGH','ASSIGNED',?,?,?,'[]',?,?)");
  for(const [id,dept] of [[desk,'Front Desk'],[ops,'Management']])insert.run(id,id,property,id,id,dept+' test follow-up',dept,from.person.id,JSON.stringify({source:'SOURCE_TRUTH',evidencePolicy:[],verificationPolicy:[],independentVerification:true,deadlinePolicy:'SOURCE',escalationPolicy:[]}),stamp,stamp);
  await page.goto('/operations/handover');
  const card=dept=>page.locator('article').filter({hasText:dept+' test follow-up'});
  const fd=card('Front Desk'),mg=card('Management');
  const showTransfer=async row=>{
    const records=page.locator('#requirement-transfers');
    if(await records.getAttribute('open')===null)await records.locator(':scope > summary').click();
    const detail=row.locator('details');
    if(await detail.getAttribute('open')===null)await detail.locator('summary').click();
  };
  await expect(page.locator('#requirement-transfers')).not.toHaveAttribute('open','');
  await showTransfer(fd);
  await fd.getByText('Transfer ownership').click({timeout:8000});
  await expect(fd.locator('form')).toContainText(to.user.displayName);
  await expect(fd.locator('select')).toHaveCount(0);
  await fd.locator('textarea').fill('Check the late arrival');
  const shifts=state.scheduleAssignments;
  state.scheduleAssignments=[];save();
  await fd.getByText('Request handover').click();
  await expect(fd.getByText(/No other published/)).toBeVisible();
  // Check the rejection after the replacement plan has rendered.
  await expect(page.getByRole('alert').filter({hasText:'Handover not sent'})).toBeVisible();
  state.scheduleAssignments=shifts;save();
  await fd.getByText('Refresh handover').click();
  await fd.getByText('Transfer ownership').click();
  await expect(fd.locator('textarea')).toHaveValue('Check the late arrival');
  await fd.getByText('Request handover').click();
  await expect(fd.getByText(/Handover requested/)).toBeInViewport();
  await page.reload();await expect(fd).toContainText('must explicitly accept');
  await page.setViewportSize({width:390,height:844});
  await showTransfer(mg);
  await mg.getByText('Choose Operations cover').click();
  await expect(mg.locator('select')).toHaveValue('');
  await mg.locator('select').selectOption(to.person.id);
  await mg.locator('textarea').fill('Cover while away');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await mg.getByText('Request handover').click();
  await expect(mg.getByText(/Handover requested/)).toBeInViewport();
  await page.reload();await expect(mg).toContainText('Cover while away');
  const staff=await receiver.newPage();await login(staff,baseURL,to.user.userCode,'7755');
  await staff.goto('/operations/staff-overview/handover');
  const accept=staff.getByRole('button',{name:'Accept ownership'});
  await expect(accept).toHaveCount(2);
  await accept.first().click();await expect(staff.getByText(/Ownership accepted/)).toBeVisible();
  await staff.reload();await expect(accept).toHaveCount(1);await accept.click();
  await expect(staff.getByText(/Ownership accepted/)).toBeVisible();
  await staff.reload();
  await expect(staff.locator('#personal-transfers')).not.toHaveAttribute('open','');
  await staff.locator('#personal-transfers > summary').click();
  await expect(staff.getByText('Incoming to you',{exact:true})).toBeVisible();await expect(accept).toHaveCount(0);
  await page.reload();
  for(const row of [mg,fd]){await expect(row).toContainText(to.user.displayName);await expect(row).not.toContainText('must explicitly accept');}
  // On the same Front Desk item, dated House Manager coverage must enable
  // manual cover only for the published manager. The ordinary shift returns after.
  state.scheduleAssignments.push({...shifts[0],id:randomUUID(),function:'Management',position:'House responsible'});
  save();await page.reload();await showTransfer(fd);await fd.getByText('Choose Operations cover').click();
  await expect(fd.locator('select')).toHaveValue('');
  await expect(fd.locator('select option[value="'+from.person.id+'"]')).toHaveCount(1);
  state.scheduleAssignments.at(-1).personId=from.person.id;save();await page.reload();
  await showTransfer(fd);
  await expect(fd.getByText('Transfer ownership')).toBeVisible();
 }finally{
  await receiver.close();state.scheduleAssignments=prior;state.schedulePublications=publications;state.standingResponsibilityLinks=standing;save();
  db.prepare('DELETE FROM houseos_requirements WHERE id IN (?,?)').run(desk,ops);db.close();
 }
});
