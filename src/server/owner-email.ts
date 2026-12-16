import {createHmac,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';

// Dedicated server settings, never directory contact details or a caller-supplied recipient.
export function ownerSettings(){
 const email=process.env.HOUSEOS_OWNER_EMAIL?.trim().toLowerCase();
 const id=process.env.HOUSEOS_OWNER_EMAIL_ID?.trim();
 const key=process.env.HOUSEOS_OWNER_LINK_KEY;
 if(!email||email.length>254||!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)
   ||!id||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
   ||!key||!/^[a-f0-9]{64}$/.test(key))return null;
 return {email,id,key};
}
type Settings=NonNullable<ReturnType<typeof ownerSettings>>;
type Account={id:string;pin_hash:string;pin_salt:string;active:boolean;user_code:string|null;role:string};
const marker='owner-email-v1:';
export function emailOnly(row:Pick<Account,'id'|'pin_hash'>){
 return row.pin_hash?.startsWith(marker)||row.id===ownerSettings()?.id;
}
const mac=(config:Settings,data:string)=>createHmac('sha256',config.key).update(JSON.stringify([config.id,config.email,data])).digest('hex');
const prefix=(config:Settings)=>marker+mac(config,'identity')+':';
export function pendingCredential(config:Settings){return prefix(config)+'pending';}
const pendingSetup=(row:Account)=>emailOnly(row)&&row.pin_hash.endsWith(':pending');
export function matchesIdentity(row:Account,config:Settings){
 return row.id===config.id&&row.role==='Owner'&&!!row.user_code&&row.pin_hash.startsWith(prefix(config))
   &&(row.active?/^[0-9a-f]{64}$/.test(row.pin_hash.slice(prefix(config).length)):pendingSetup(row));
}
export function emailSessionAllowed(row:Account,token:string){
 if(!emailOnly(row))return true;
 const config=ownerSettings();
 return !!config&&row.active&&matchesIdentity(row,config)&&token.startsWith('s1.');
}

const ttl=30*60_000;
function signature(row:Account,config:Settings,expires:string){
 return mac(config,JSON.stringify(['set-password',row.pin_salt,row.active,row.user_code,expires]));
}
export function validSetupLink(row:Account,config:Settings,token:string){
 const [expires,proof]=token.split('.');
 if(!/^\d{13}\.[0-9a-f]{64}$/.test(token)||!matchesIdentity(row,config))return false;
 const now=Date.now();
 return +expires>now&&+expires<=now+ttl&&timingSafeEqual(Buffer.from(proof),Buffer.from(signature(row,config,expires)));
}
export function mailReady(){
 return !!process.env.HOUSEOS_RESEND_KEY?.trim()&&!!process.env.HOUSEOS_MAIL_FROM?.trim();
}
export async function sendPasswordLink(row:Account,config:Settings){
 if(!matchesIdentity(row,config)||!mailReady())throw Error('Email setup unavailable.');
 // Stable for each ten-minute retry window. A successful password write rotates
 // the credential salt and invalidates every earlier link, even concurrent sends.
 const expires=String(Math.floor(Date.now()/600000)*600000+ttl);
 const proof=signature(row,config,expires);
 const verb=row.active?'Reset':'Set';
 const response=await fetch('https://api.resend.com/emails',{
  method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
  headers:{Authorization:'Bearer '+process.env.HOUSEOS_RESEND_KEY,'Content-Type':'application/json','Idempotency-Key':mac(config,'delivery:'+proof)},
  body:JSON.stringify({from:process.env.HOUSEOS_MAIL_FROM,to:[config.email],subject:verb+' your House OS password',
   text:verb+' your password for Owner 1 at Apapacho using this one-time link. It expires within 30 minutes.\n\nhttps://houseosmx.vercel.app/app#owner-setup='+expires+'.'+proof+'\n\nIf you did not expect this email, ignore it. Do not share the link.'})
 });
 if(!response.ok||!(await response.json())?.id)throw Error('Email delivery could not be confirmed.');
}
function derive(password:string,salt:string){
 return new Promise<Buffer>((resolve,reject)=>scrypt(password,'houseos-owner-v1:'+salt,32,
  {N:32768,r:8,p:3,maxmem:64*1024*1024},(error,value)=>error?reject(error):resolve(value)));
}
export function validPassword(password:string,config:Settings){
 return password.length<=256&&Array.from(password.trim()).length>=15&&password.toLowerCase()!==config.email;
}
export async function newCredential(password:string,config:Settings){
 if(!validPassword(password,config))throw Error('Invalid password.');
 const salt=randomBytes(32).toString('hex');
 return {pin_salt:salt,pin_hash:prefix(config)+(await derive(password,salt)).toString('hex')};
}
export async function checkPassword(row:Account,config:Settings,email:string,password:string){
 const attempt=await derive(password.length<=256?password:'',row.pin_salt);
 return matchesIdentity(row,config)&&row.active&&validPassword(password,config)
  &&timingSafeEqual(attempt,Buffer.from(row.pin_hash.slice(prefix(config).length),'hex'))
  &&email.trim().toLowerCase()===config.email;
}
