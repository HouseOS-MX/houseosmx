import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {randomUUID,randomBytes} from 'node:crypto';
import {POST} from '@/app/api/auth/login/route';
import {ownerSettings} from '@/server/owner-email';
import {stageOwnerInvitation,finishOwnerInvitation,requestOwnerLink,setOwnerPassword,authenticateUser,
 resetUserPin,sessionUser,updateUserProfile,changeInactiveUserCode} from '@/server/house-store';

type Row=Record<string,string|boolean>;
let users:Row[],sessions:Row[],messages:{to:string[];text:string}[],admit:boolean;
const address='owner@example.invalid';
const password='Only synthetic test words 1';
const origin='https://house.test';
function post(body:Record<string,string>,sender=origin){
 return POST(new Request(origin+'/api/auth/login',{method:'POST',headers:{origin:sender,'content-type':'application/json'},body:JSON.stringify({method:'email',...body})}));
}
function token(){return messages.at(-1)!.text.split('#owner-setup=')[1].split('\n')[0];}
async function invite(){
 await stageOwnerInvitation('77');await finishOwnerInvitation();return token();
}
beforeEach(()=>{
 users=[];sessions=[];messages=[];admit=true;
 for(const [name,value] of Object.entries({
  SUPABASE_URL:'https://synthetic.invalid',SUPABASE_SECRET_KEY:'sb_secret_fixture',
  HOUSEOS_OWNER_EMAIL:address,HOUSEOS_OWNER_EMAIL_ID:randomUUID(),
  HOUSEOS_OWNER_LINK_KEY:randomBytes(32).toString('hex'),HOUSEOS_RESEND_KEY:'fixture',HOUSEOS_MAIL_FROM:'house@example.invalid'
 }))vi.stubEnv(name,value);
 vi.stubGlobal('fetch',vi.fn(async(input:string,init:RequestInit={})=>{
  const url=new URL(input),body=init.body?JSON.parse(String(init.body)):null;
  if(url.hostname==='api.resend.com'){messages.push(body);return Response.json({id:'simulated'});}
  if(url.hostname!=='synthetic.invalid')throw Error('Network disabled.');
  if(url.pathname.endsWith('/houseos_login_attempt'))return Response.json({allowed:admit});
  const session=url.pathname.endsWith('/houseos_sessions');
  const rows=session?sessions:users;
  const found=rows.filter(row=>[...url.searchParams].every(([key,value])=>
   ['select','limit','order'].includes(key)||value==='eq.'+row[key]));
  if(init.method==='POST'){
   if(rows.some(row=>row.id===body.id))return Response.json({message:'already exists'},{status:409});
   rows.push(body);return Response.json([body]);
  }
  if(init.method==='DELETE'){sessions=sessions.filter(row=>!found.includes(row));return new Response(null,{status:204});}
  if(init.method==='PATCH')found.forEach(row=>Object.assign(row,body));
  return Response.json(session?found.map(row=>({...row,user:users.find(user=>user.id===row.user_id)})):found);
 }));
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();});
describe('one invitation-only Owner identity',()=>{
 it('is off without the server allowlist and rejects cross-origin requests',async()=>{
  expect((await post({action:'login'},'https://elsewhere.invalid')).status).toBe(401);
  vi.stubEnv('HOUSEOS_OWNER_EMAIL','');
  expect(ownerSettings()).toBeNull();
  expect((await post({action:'set',password})).status).toBe(401);
  await expect(stageOwnerInvitation('77')).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
 });
 it('cannot request a link before the approved grant finishes or select another recipient',async()=>{
  await stageOwnerInvitation('77');
  await requestOwnerLink(address);expect(messages).toHaveLength(0);
  await finishOwnerInvitation();
  await requestOwnerLink('someone@example.invalid');
  expect(messages).toHaveLength(1);expect(messages[0].to).toEqual([address]);
  expect(users[0]).toMatchObject({display_name:'Owner 1',active:false,role:'Owner'});
  await expect(stageOwnerInvitation('76')).rejects.toThrow();
  await expect(updateUserProfile(String(users[0].id),{active:true})).rejects.toThrow();
  await expect(changeInactiveUserCode(String(users[0].id),'77','78')).rejects.toThrow();
  expect((await post({action:'login',email:address,password})).status).toBe(401);
 });
 it('rejects altered, expired or rebound links and short passwords without activating',async()=>{
  const link=await invite();
  expect(await setOwnerPassword(link.slice(0,-1)+'x',password)).toBe(false);
  expect(await setOwnerPassword(link,'short')).toBe(false);
  vi.stubEnv('HOUSEOS_OWNER_EMAIL','another@example.invalid');
  expect(await setOwnerPassword(link,password)).toBe(false);
  vi.stubEnv('HOUSEOS_OWNER_EMAIL',address);
  vi.useFakeTimers();vi.setSystemTime(Date.now()+31*60000);
  expect(await setOwnerPassword(link,password)).toBe(false);expect(users[0].active).toBe(false);
 });
 it('only one submission wins and no PIN can be set',async()=>{
  const link=await invite();
  const results=await Promise.all([setOwnerPassword(link,password),setOwnerPassword(link,password+'2')]);
  expect(results.sort()).toEqual([false,true]);
  expect(await setOwnerPassword(link,password)).toBe(false);
  expect(await authenticateUser('77','1234')).toBeNull();
  await expect(resetUserPin(String(users[0].id),'1234')).rejects.toThrow();
  expect(JSON.stringify(users)).not.toContain(password);
 });
 it('sets a password without signing in, checks the limiter, then invalidates earlier sessions on recovery',async()=>{
  const link=await invite();
  const setup=await post({action:'set',token:link,password});
  expect(setup.status).toBe(200);expect(setup.headers.has('set-cookie')).toBe(false);
  const login={action:'login',email:address.toUpperCase(),password};
  expect((await post({...login,email:'another@example.invalid'})).status).toBe(401);
  expect((await post({...login,password:password+'x'})).status).toBe(401);
  admit=false;expect((await post(login)).status).toBe(401);admit=true;
  const signed=await post(login);
  expect(signed.status).toBe(200);
  const cookie=signed.headers.get('set-cookie')!.split(';')[0].split('=')[1];
  expect(await sessionUser(cookie)).toMatchObject({role:'Owner',displayName:'Owner 1'});
  await requestOwnerLink(address);
  expect(await setOwnerPassword(token(),password+'2')).toBe(true);
  expect(await sessionUser(cookie)).toBeNull();
  expect((await post(login)).status).toBe(401);
  expect((await post({...login,password:password+'2'})).status).toBe(200);
  await requestOwnerLink(address);
  await updateUserProfile(String(users[0].id),{active:false});
  expect(await setOwnerPassword(token(),password)).toBe(false);
  expect((await post({...login,password:password+'2'})).status).toBe(401);
 });
});
