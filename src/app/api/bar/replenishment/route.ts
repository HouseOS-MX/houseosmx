import {currentServiceWeek} from '@/server/bar-weekly-sales';
import {canReadPurchasingSales} from '@/domain/bar-alcohol-purchasing';
import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {withHumanAttribution,currentHumanAttribution} from '@/server/human-attribution-context';
import {inventoryProperty} from '@/server/bar-inventory-standard';
import {barReplenishmentAuthority,readBarReplenishment,readBarPurchaseMonth,changeBarReplenishment,recordBarPurchaseTotal,BarOrderError} from '@/server/bar-replenishment';
import {withPurchaseExpenseCoverage} from '@/server/accounting-expenses';

export const runtime='nodejs',dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
const failure=(error:unknown)=>Response.json({ok:false,error:error instanceof BarOrderError?error.message:'Saved ordering state is unavailable. Keep your entries and check saved state before retrying.'},{status:error instanceof BarOrderError?error.status:503,headers});
async function access(request:Request){
 const user=await sessionUser((await cookies()).get('houseos_session')?.value);
 if(!user)throw new BarOrderError('Sign in before accessing Bar ordering.',401);
 const propertyId=new URL(request.url).searchParams.get('propertyId')||inventoryProperty(),profile=await resolvedAccessProfileForUser(user);
 if(!profile||!barReplenishmentAuthority(profile,propertyId).read)throw new BarOrderError('Property Bar inventory access is required.',403);
 return{user,profile,propertyId,permissions:barReplenishmentAuthority(profile,propertyId)};
}
export async function GET(request:Request){try{const auth=await access(request);const params=new URL(request.url).searchParams;if(params.get('view')==='week'){
 if(!canReadPurchasingSales(auth.profile))throw new BarOrderError('Bar sales access required.',403);
 return Response.json(await currentServiceWeek(),{headers});
 }const saved=params.get('view')==='purchases'?await readBarPurchaseMonth(auth.propertyId,params.get('purchaseMonth')||undefined):await readBarReplenishment(auth.propertyId,params.get('deliveryDate')||undefined,params.get('purchaseMonth')||undefined);const view=await withPurchaseExpenseCoverage(saved,auth.profile);return Response.json({...view,permissions:auth.permissions},{headers});}catch(error){return failure(error);}}
async function post(request:Request){try{
 const auth=await access(request);if(!auth.permissions.manage)throw new BarOrderError('BAR_STOCK_COUNT is required.',403);
 const text=await request.text();if(text.length>32000)throw new BarOrderError('Order request is too large.',413);
 let body;try{body=JSON.parse(text);}catch{throw new BarOrderError('An order action is required.');}
 if(!body||typeof body!=='object'||Array.isArray(body))throw new BarOrderError('An order action is required.');
 const actor=await currentHumanAttribution();if(!actor||actor.actorUserId!==auth.user.id)throw new BarOrderError('Authenticated audit attribution is unavailable.',503);
 const saved=body.action==='PURCHASE_TOTAL'?await recordBarPurchaseTotal(auth.propertyId,auth.profile,actor,body):await changeBarReplenishment(auth.propertyId,auth.profile,actor,body);
 const view=await withPurchaseExpenseCoverage(saved,auth.profile);
 return Response.json({...view,permissions:auth.permissions},{headers});
}catch(error){return failure(error);}}
export const POST=withHumanAttribution(post);
