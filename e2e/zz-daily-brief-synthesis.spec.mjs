import {test,expect} from '@playwright/test';
test('Daily Brief republish gives feedback, retains the visible edition after refresh and exposes previous history',async({page})=>{
 if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||!process.env.HOUSEOS_DB_PATH)throw new Error('Local synthetic browser fixture only');
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const old={version:1,date,briefTime:'07:00',generatedAt:`${date}T13:05:00Z`,sourceSnapshotGeneratedAt:`${date}T13:05:00Z`,data:{today:null,turnover:null,guests:null,guestMoments:{},programming:[],coverage:[],exceptions:[]},operationalView:{version:1,sections:[{title:'House today.',paragraphs:['Synthetic earlier edition: 12 guests in house.']}],successConditions:['Published coverage is confirmed.'],commitments:[]}};
 let retained=old,posts=0;
 // The server CAS/source boundary is covered independently. This browser case
 // exercises normal user retrieval and failure feedback without external sources.
 await page.route('**/api/operations/daily-brief/published**',async route=>{
  if(route.request().method()==='POST'){
   posts++;const body=route.request().postDataJSON();expect(body.expectedGeneratedAt).toBe(old.generatedAt);
   retained={...old,generatedAt:new Date().toISOString(),operationalView:{...old.operationalView,sections:[{title:'House today.',paragraphs:['Synthetic current edition: 17 guests in house. Turnover flow needs attention.']}]},publicationHistory:[{revision:1,republishedAt:new Date().toISOString(),republishedBy:'E2E Owner',brief:old}]};
   return route.fulfill({json:{ok:true,brief:retained,message:'Today’s Brief was regenerated and republished. The previous edition is retained in Brief record.'}});
  }
  return route.fulfill({json:{ok:true,brief:retained,canRepublish:true}});
 });
 await page.goto('/operations/briefing');
 const spoken=page.locator('[data-daily-brief-spoken]').first();await expect(spoken).toContainText('12 guests in house');
 await page.getByRole('button',{name:'Regenerate and republish today’s Brief',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Brief was regenerated'})).toBeVisible();await expect(spoken).toContainText('17 guests in house');expect(posts).toBe(1);
 await page.reload();await expect(spoken).toContainText('17 guests in house');await expect(page.getByRole('heading',{name:'What must be true by tonight',exact:true}).first()).toBeVisible();
 await page.getByText('Brief record',{exact:true}).click();await page.getByText(/Previous edition ·/).click();await expect(page.locator('details').filter({hasText:'Previous edition ·'}).last()).toContainText('12 guests in house');
 await page.route('**/api/operations/daily-brief/published',route=>route.fulfill({status:409,json:{ok:false,error:'Required current sources could not be established. Today’s Brief was not republished.'}}));
 await page.getByRole('button',{name:'Regenerate and republish today’s Brief',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'not republished'})).toBeVisible();await expect(spoken).toContainText('17 guests in house');
});
