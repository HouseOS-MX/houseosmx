import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {deskCashEntry} from '@/server/accounting-expenses';
import {ExpenseError} from '@/domain/accounting-expenses';
import {canEnterDeskCash} from '@/domain/desk-cash';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store'}});

export const POST=withHumanAttribution(async(request:Request)=>{
 const auth=await authorizeDataAccess(['FRONT_DESK_VIEW']);
 if('response'in auth)return auth.response;
 if(!canEnterDeskCash(auth.user,auth.profile))return reply({error:'Cash entry unavailable.'},403);
 if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'JSON required.'},415);
 const raw=await request.text();
 if(new TextEncoder().encode(raw).length>16384)return reply({error:'Cash entry too large.'},413);
 let input;
 try{input=JSON.parse(raw)}catch{return reply({error:'Invalid cash entry.'},400)}
 if(!input||typeof input!=='object'||Array.isArray(input))return reply({error:'Invalid cash entry.'},400);
 try{
  return reply(await deskCashEntry(input,auth.profile,auth.user));
 }catch(e){
  // Do not identify matching expenses or disclose internal Accounting errors.
  if(e instanceof ExpenseError&&e.status===409)return reply({error:'Possible duplicate or conflict. Ask Accounting to check before trying again.'},409);
  if(e instanceof ExpenseError&&e.status<500)return reply({error:'Check the amount, date, source and purchase details.'},400);
  return reply({error:'Save unconfirmed. Check this submission before retrying.'},503);
 }
});
