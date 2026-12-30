import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,scryptSync} from 'node:crypto';
import {basename,dirname} from 'node:path';
const failure='User code or PIN is incorrect, or sign-in is temporarily limited. Wait and try again.';
async function enter(page,code,pin){await page.getByRole('textbox').fill(code);for(const digit of pin)await page.getByRole('button',{name:digit,exact:true}).click();await page.getByRole('button',{name:'ENTER',exact:true}).click();}
test('Owner and Reception see uniform denials, temporary protection and normal recovery with refresh persistence',async({page})=>{
 const file=process.env.HOUSEOS_DB_PATH;if(!file||!basename(dirname(file)).startsWith('houseos-login-e2e-'))throw Error('Dedicated disposable local database required');
 const setup=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Login Owner',pin:'2468'}});expect(setup.status()).toBe(200);await page.request.post('/api/auth/logout');
 const db=new DatabaseSync(file),staff=randomUUID();db.exec('PRAGMA busy_timeout=5000');db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?,?)').run(staff,'02','Synthetic Login Reception','Reception','synthetic',scryptSync('1357','synthetic',32).toString('hex'),1,new Date().toISOString());
 try{
  await page.goto('/tools/events');await expect(page.getByRole('heading',{name:'Enter the house.',exact:true})).toBeVisible();
  await enter(page,'01','0000');await expect(page.getByText(failure,{exact:true})).toBeVisible();
  for(let i=0;i<4;i++)expect((await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'0000'}})).status()).toBe(401);
  await enter(page,'01','2468');await expect(page.getByText(failure,{exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('temporary-denial.png')});
  await enter(page,'02','1357');await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();
  await page.reload();await expect(page.getByRole('button',{name:'Logout',exact:true})).toBeVisible();expect((await page.evaluate(()=>fetch('/api/auth/status').then(r=>r.json()))).user.id).toBe(staff);
  await page.getByRole('button',{name:'Logout',exact:true}).click();
  // Advance the isolated database deadline, not the application clock or enforcement path.
  db.prepare("UPDATE login_limits SET locked_until=? WHERE bucket='a:01'").run(Date.now()-1);
  await enter(page,'01','2468');await expect(page.getByRole('heading',{name:'Activity + Event Builder',exact:true})).toBeVisible();
  const owner=(await page.evaluate(()=>fetch('/api/auth/status').then(r=>r.json()))).user;expect(owner.displayName).toBe('Synthetic Login Owner');
  await page.reload();await expect(page.getByRole('heading',{name:'Activity + Event Builder',exact:true})).toBeVisible();await page.screenshot({path:test.info().outputPath('owner-recovered.png')});
  expect(db.prepare('SELECT count(*) AS total FROM login_limits WHERE bucket=?').get('a:01').total).toBe(1);
 }finally{db.close();}
});

// The synthetic API tests exercise the real credential and session handlers.
// This browser test keeps mail, storage and all operator data isolated.
test('Management is the default, Staff is reversible and setup links work on phone and desktop',async({page})=>{
 await page.route('**/api/auth/status',route=>route.fulfill({json:{authenticated:false,user:null,profile:null,needsBootstrap:false,emailLogin:true,emailRecovery:true}}));
 const attempts=[];
 await page.route('**/api/auth/login',route=>{
  const data=route.request().postDataJSON();attempts.push(data.action);
  if(data.action==='set'&&data.token==='fixture-only')return route.fulfill({json:{saved:true}});
  if(data.action==='link')return route.fulfill({status:202,json:{accepted:true}});
  return route.fulfill({status:401,json:{error:'Check your email and password.'}});
 });
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});
  await page.goto('/app');
  const management=page.getByRole('button',{name:'Management',exact:true});
  const staff=page.getByRole('button',{name:'Staff',exact:true});
  await expect(management).toHaveAttribute('aria-pressed','true');
  await page.getByLabel('Email',{exact:true}).fill('sample@example.invalid');
  await staff.click();
  await expect(staff).toHaveAttribute('aria-pressed','true');
  await page.getByLabel('User code').fill('03');
  await page.getByRole('button',{name:'7',exact:true}).click();
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(staff).toHaveAttribute('aria-pressed','true');
  await management.click();
  await expect(page.getByLabel('Email',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'Forgot password?'}).click();
  await page.getByLabel('Email',{exact:true}).fill('owner@example.invalid');
  await page.getByRole('button',{name:'Send link'}).click();
  await expect(page.getByRole('status')).toContainText('check your inbox');
  await page.goto('about:blank');
  await page.goto('/app#owner-setup=fixture-only');
  await expect(page.getByRole('heading',{name:'Choose your password'})).toBeVisible();
  expect(page.url()).not.toContain('fixture-only');
  expect(attempts.at(-1)).toBe('link');
  await page.getByLabel('New password').fill('Synthetic test password');
  await page.getByLabel('Confirm password').fill('Different synthetic password');
  await page.getByRole('button',{name:'Save password'}).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('same password');
  await page.getByLabel('Confirm password').fill('Synthetic test password');
  await page.getByRole('button',{name:'Save password'}).click();
  await expect(page.getByRole('status')).toContainText('Password saved');
  expect(attempts.at(-1)).toBe('set');
  await page.getByLabel('Email',{exact:true}).fill('owner@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('Incorrect synthetic');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('Check your email');
  await staff.click();
  await expect(page.getByRole('heading',{name:'Enter the house.'})).toBeVisible();
  await expect(page.getByLabel('User code')).toHaveValue('');
  await expect(page.getByLabel('0 of 4 PIN digits entered')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.reload();
  await expect(management).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('heading',{name:'Sign in with email'})).toBeVisible();
 }
});
