import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import Excel from 'exceljs';
const property='8335835769864192',period='2026-11',ledgerScope=`accounting-expenses:${property}`;
async function setup(page){
 const path=process.env.HOUSEOS_DB_PATH;if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||!path||!basename(dirname(path)).startsWith('houseos-e2e-'))throw Error('Money export fixtures require disposable local storage.');
 let response=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});if(response.status()===409)response=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});expect(response.ok()).toBeTruthy();const token=(response.headers()['set-cookie']||'').match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 const db=new DatabaseSync(path),before=new Map(),stamp=new Date().toISOString();
 const put=(scope,state,revision=6001)=>{if(!before.has(scope))before.set(scope,db.prepare('SELECT * FROM shared_documents WHERE scope=?').get(scope));db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)').run(scope,revision,JSON.stringify(state),stamp,'SYNTHETIC EXPORT FIXTURE');};
 const rows=Array.from({length:75},(_,i)=>({id:`SYN-EXPORT-${i}`,propertyId:property,revision:1,expenseDate:'2026-11-20',category:{level1:'Operations',level2:'Staff Costs',level3:i%2?'Bar Staff Wages':'Reception Staff Wages'},amount:i+1,currency:'MXN',description:`Synthetic export expense ${i}`,supplier:'',reference:'',paid:null,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:i%3?'PNL_COST':'UNCLASSIFIED',history:[]}));
 put(ledgerScope,{schemaVersion:1,propertyId:property,expenses:rows,operations:[],reports:{}});
 for(let i=1;i<=30;i++){const date=`2026-11-${String(i).padStart(2,'0')}`;put(`canonical:${property}:reporting-${date}`,{schemaVersion:1,domain:`reporting-${date}`,source:'CLOUDBEDS_REPORTING',propertyId:property,serviceDate:date,syncedAt:stamp,data:{date,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',today:{roomRevenue:100,totalRevenue:100}}});}
 const hash=()=>createHash('sha256').update(db.prepare('SELECT state_json FROM shared_documents WHERE scope=?').get(ledgerScope).state_json).digest('hex');
 const restore=()=>{for(const[scope,row]of before){if(row)db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)').run(row.scope,row.revision,row.state_json,row.updated_at,row.updated_by);else db.prepare('DELETE FROM shared_documents WHERE scope=?').run(scope);}db.close();};
 return{db,rows,put,hash,restore};
}
async function downloaded(page,name,path){
 let release;const held=new Promise(resolve=>release=resolve);await page.route('**/api/money/export?**',async route=>{const response=await route.fetch();await held;await route.fulfill({response});},{times:1});
 const event=page.waitForEvent('download');await page.getByRole('button',{name,exact:true}).click();
 try{const pending=page.getByRole('button',{name:'Preparing Excel…',exact:true});await expect(pending).toBeDisabled();await expect(pending).toHaveCSS('background-color','rgb(223, 220, 211)');await expect(pending).toHaveCSS('cursor','not-allowed');}finally{release();}
 const file=await event;await file.saveAs(path);const book=new Excel.Workbook();await book.xlsx.readFile(path);return{file,book};
}
test('normal Money screens download both real server workbooks, all selected rows and partial qualifications without a financial mutation',async({page},info)=>{
 const f=await setup(page);try{
  const before=f.hash(),mutations=[];page.on('request',r=>{if(r.url().includes('/api/money/')&&r.method()!=='GET')mutations.push(r.method());});
  await page.setViewportSize({width:1440,height:1000});await page.goto('/operations/money?period=2026-11&currency=MXN&tab=pnl');await expect(page.getByRole('button',{name:'Export P&L',exact:true})).toBeEnabled();
  const action=page.getByRole('button',{name:'Export P&L',exact:true});await expect(action).toHaveCSS('background-color','rgb(255, 90, 44)');await expect(action).toHaveCSS('color','rgb(23, 23, 21)');await action.hover();await expect(action).not.toHaveCSS('box-shadow','none');await action.press('Tab');await page.keyboard.press('Shift+Tab');await expect(action).toBeFocused();await expect(action).toHaveCSS('outline-width','2px');
  const pnl=await downloaded(page,'Export P&L',info.outputPath('pnl.xlsx'));expect(pnl.file.suggestedFilename()).toBe('house-os-pnl-apapacho-2026-11-global-MXN.xlsx');expect(pnl.book.worksheets.map(s=>s.name)).toEqual(['P&L','Source coverage']);let result;pnl.book.worksheets[0].eachRow(row=>{if(row.getCell(1).value==='Recorded result · provisional')result=row.getCell(4).value;});expect(result).toBe('Unavailable');expect(JSON.stringify(pnl.book.worksheets[0].getSheetValues())).toContain('not net income');await expect(page.getByRole('status').filter({hasText:'Download started:'})).toBeVisible();
  await page.screenshot({path:info.outputPath('pnl-1440.png'),fullPage:true});
  await page.goto('/operations/money?period=2026-11&currency=MXN&tab=expenses');await expect(page.getByRole('button',{name:'Export expenses',exact:true})).toBeEnabled();await page.getByLabel('Business view').selectOption('BAR');await page.getByLabel('Awaiting P&L treatment only').check();
  const expected=f.rows.filter(r=>r.category.level3==='Bar Staff Wages'&&r.treatment==='UNCLASSIFIED'),expenses=await downloaded(page,'Export expenses',info.outputPath('expenses.xlsx')),sheet=expenses.book.worksheets[0];expect(sheet.rowCount-7).toBe(expected.length);expect(sheet.getCell('B5').value).toBe(expected.reduce((n,r)=>n+r.amount,0));expect(sheet.getCell('D5').value).toBe(expected.length);expect(f.hash()).toBe(before);expect(mutations).toEqual([]);
  await page.reload();await expect(page.getByRole('button',{name:'Export expenses',exact:true})).toBeEnabled();await page.setViewportSize({width:390,height:844});await expect(page.getByRole('button',{name:'Export expenses',exact:true})).toBeVisible();await page.screenshot({path:info.outputPath('expenses-390.png'),fullPage:true});
  await expect(page.getByRole('button',{name:'Export expenses',exact:true})).toHaveCSS('background-color','rgb(255, 90, 44)');await expect(page.getByRole('button',{name:'Export expenses',exact:true})).toHaveCSS('color','rgb(23, 23, 21)');
 }finally{f.restore();}
});
test('a concurrent canonical change produces clear refresh feedback and no file until a fresh read, including phone layout',async({page},info)=>{
 const f=await setup(page);try{
  await page.setViewportSize({width:390,height:844});await page.goto('/operations/money?period=2026-11&currency=MXN&tab=expenses');await expect(page.getByRole('button',{name:'Export expenses',exact:true})).toBeEnabled();const state=JSON.parse(f.db.prepare('SELECT state_json FROM shared_documents WHERE scope=?').get(ledgerScope).state_json);state.expenses[0].amount=1.25;f.put(ledgerScope,state,6002);
  let downloads=0;page.on('download',()=>downloads++);await page.getByRole('button',{name:'Export expenses',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'Saved data or access changed'})).toBeVisible();expect(downloads).toBe(0);
  await page.getByRole('button',{name:'Refresh saved records',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Saved records reloaded.'})).toBeVisible();const before=f.hash(),{book}=await downloaded(page,'Export expenses',info.outputPath('expenses-refreshed.xlsx'));expect(book.worksheets[0].rowCount-7).toBe(75);expect(book.worksheets[0].getCell('B5').value).toBe(2850.25);expect(f.hash()).toBe(before);
  await page.goto('/operations/money?period=2026-11&currency=MXN&tab=pnl');await expect(page.getByRole('button',{name:'Export P&L',exact:true})).toBeVisible();await page.screenshot({path:info.outputPath('pnl-390.png'),fullPage:true});
  await expect(page.getByRole('button',{name:'Export P&L',exact:true})).toHaveCSS('background-color','rgb(255, 90, 44)');
 }finally{f.restore();}
});
