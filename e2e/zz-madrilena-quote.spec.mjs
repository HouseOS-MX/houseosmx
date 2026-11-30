import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';

test('Madrileña quote saves, reopens and is shared without repricing source or recorded orders',async({page,browser},testInfo)=>{
 const file=process.env.HOUSEOS_DB_PATH;
 if(process.env.VERCEL||process.env.SUPABASE_URL||!file||!basename(dirname(file)).startsWith('houseos-e2e-'))throw Error('Synthetic local storage required');
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Quote Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);const origin=testInfo.project.use.baseURL,token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 const property='8335835769864192',uuid='0b40af88-3bcd-4a40-8895-bd54553cf893',at=new Date().toISOString(),scope=`bar-inventory-standard:${property}`;
 const item={uuid,supplyId:'IN-1793224742914',name:'Jarabe Madrileña',category:'Jarabe',presentationName:null,presentationUnit:'MILLILITER',recipeUnit:'MILLILITER',presentationToRecipeMultiplier:1000,currentCountPresentation:11.96,currentCountRecipe:11960,stockConfirmed:true,lastCountDate:at,price:63,priceWithTaxes:63,supplier:'Synthetic supplier',supplierUuid:'synthetic-supplier',status:'OK',recordedValue:753.48};
 const confirmation={unit:'BOTTLE',confirmedAt:at,actor:{actorUserId:'synthetic-original',actorUserCode:'SYNTHETIC',actorName:'Synthetic original',actorRole:'Owner'},rawPresentationName:null,rawPresentationUnit:'MILLILITER',pricePerUnitConfirmed:false};
 const threshold={supplyUuid:uuid,supplyId:item.supplyId,name:item.name,unitLabel:'MILLILITER',minimum:20,ideal:35,updatedAt:at,unitConfirmation:confirmation};
 const state={published:{version:1,status:'PUBLISHED',thresholds:[threshold],createdAt:at,updatedAt:at},draft:null,history:[]};
 const source={ok:true,source:'parrot',asOf:at,freshness:'LIVE',supplyCenter:{uuid:'f026b685-220e-46b3-8b1e-73d7f3370dbd'},items:[item],coverage:{suppliesFetched:1,truncated:false,rateLimitRemaining:null},summary:{supplies:1,counted:1,negativeStock:0,zeroStock:0,positiveStock:1,neverCounted:0,minConfigured:1,idealConfigured:1,priceConfigured:1,positiveInventoryValue:753.48,categories:1,suppliers:1,lastPhysicalCountAt:at}};
 const db=new DatabaseSync(file),put=(key,value)=>db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=revision+1,state_json=excluded.state_json').run(key,JSON.stringify(value),at,'SYSTEM · synthetic quote fixture'),read=key=>db.prepare('SELECT revision,state_json FROM shared_documents WHERE scope=?').get(key);
 put(scope,state);put('parrot-inventory-apapacho',source);put('bar-order:synthetic-quote-history',{status:'ORDERED',lines:[{uuid,unitCost:63,purchaseAmount:1512}],history:[]});
 const beforeSource=read('parrot-inventory-apapacho'),beforeOrder=read('bar-order:synthetic-quote-history');
 try{
  await page.goto('/operations/inventory');const panel=page.getByRole('region',{name:'MIN and PAR thresholds'});
  await panel.getByText('MIN + PAR thresholds',{exact:true}).click();await panel.getByText('Record Madrileña bottle quote',{exact:true}).click();
  await page.getByLabel('Madrileña MXN per bottle',{exact:true}).fill('64.05');await page.getByLabel('Madrileña quote evidence',{exact:true}).fill('Synthetic supplier: MXN 64.05 for one litre bottle');
  await page.getByRole('button',{name:'Save bottle quote',exact:true}).click();await expect(panel.getByRole('status')).toContainText('House OS bottle quote saved');
  const after=JSON.parse(read(scope).state_json);expect(after.published.thresholds[0].unitConfirmation.bottleQuote).toEqual({amount:64.05,currency:'MXN',evidence:'Synthetic supplier: MXN 64.05 for one litre bottle'});expect(after.history).toEqual([state.published]);
  expect(read('parrot-inventory-apapacho')).toEqual(beforeSource);expect(read('bar-order:synthetic-quote-history')).toEqual(beforeOrder);
  await page.getByText('Show replenishment details',{exact:true}).click();const costs=page.locator('details').filter({has:page.getByText('Show replenishment details',{exact:true})}).getByRole('row').filter({hasText:'Jarabe Madrileña'});await expect(costs).toContainText('24 bottles');await expect(costs).toContainText('64.05');await expect(costs).toContainText('1,537.20');
  await page.reload();await panel.getByText('MIN + PAR thresholds',{exact:true}).click();await expect(panel).toContainText('MXN 64.05 / bottle');await panel.screenshot({path:testInfo.outputPath('quote-desktop.png')});
  const r=await page.request.get(`/api/bar/inventory-standard?propertyId=${property}`);expect(r.ok()).toBe(true);expect((await r.json()).state.published.thresholds[0].unitConfirmation.bottleQuote.amount).toBe(64.05);
  const created=await page.request.post('/api/auth/users',{data:{displayName:'Synthetic quote reader',pin:'7755',role:'Reception',permissions:['BAR_STOCK_VIEW','HOUSE_OVERVIEW_VIEW'],properties:[property]}});expect(created.ok()).toBe(true);const user=(await created.json()).user;
  const ctx=await browser.newContext({baseURL:origin});try{const p=await ctx.newPage(),signed=await p.request.post('/api/auth/login',{data:{userCode:user.userCode,pin:'7755'}});expect(signed.ok()).toBe(true);const t=signed.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];await ctx.addCookies([{name:'houseos_session',value:t,url:origin,httpOnly:true,sameSite:'Lax'}]);await p.goto('/operations/inventory');await expect(p.getByRole('region',{name:'MIN and PAR thresholds'})).toContainText('Read-only inventory access.');await p.reload();await p.getByText('MIN + PAR thresholds',{exact:true}).click();await expect(p.getByRole('region',{name:'MIN and PAR thresholds'})).toContainText('MXN 64.05 / bottle');await expect(p.getByRole('button',{name:'Save bottle quote',exact:true})).toHaveCount(0);expect((await p.request.post(`/api/bar/inventory-standard?propertyId=${property}`,{data:{action:'CONFIRM_PRICE',expectedRevision:read(scope).revision,supplyUuid:uuid,bottleQuote:{amount:1,currency:'MXN',evidence:'Denied'}}})).status()).toBe(403);}finally{await ctx.close()}
  await page.setViewportSize({width:390,height:844});await panel.screenshot({path:testInfo.outputPath('quote-390.png')});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(read('parrot-inventory-apapacho')).toEqual(beforeSource);expect(read('bar-order:synthetic-quote-history')).toEqual(beforeOrder);
 }finally{db.close()}
});
