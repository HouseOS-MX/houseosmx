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
