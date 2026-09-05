import {expect} from '@playwright/test';

export async function login(page,userCode,pin='1357'){
 const response=await page.request.post('/api/auth/login',{data:{userCode,pin}});
 expect(response.ok(),await response.text()).toBeTruthy();
 const token=(response.headers()['set-cookie']||'').match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 return response.json();
}
export async function independentActor(ownerPage,userCode,displayName,permissions){
 const created=await ownerPage.request.post('/api/auth/users',{data:{displayName,userCode,pin:'1357',role:'Front Desk Lead',permissions:permissions||'ROLE_DEFAULT',properties:['8335835769864192']}});
 expect(created.ok(),await created.text()).toBeTruthy();
 const context=await ownerPage.context().browser().newContext({baseURL:'http://127.0.0.1:3000'});
 const page=await context.newPage();await login(page,userCode);
 return{page,context};
}
export async function taskCommand(page,taskId,action,extra={}){
 const response=await page.request.post('/api/tasks',{data:{taskId,action,...extra}});
 expect(response.ok(),await response.text()).toBeTruthy();return response.json();
}
