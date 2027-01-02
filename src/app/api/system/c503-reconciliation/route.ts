import {cookies} from 'next/headers';
import {sessionUser,type StoredUser} from '@/server/house-store';
import {authorizeC503Correction,reconcileC503OriginalRequirement} from '@/server/c503-reconciliation';
export const runtime='nodejs';export const dynamic='force-dynamic';

/** C-C503-01T section 4 draft. Runtime disabled; no release/execution approved. */
export async function POST(request:Request){
 const headers={'cache-control':'no-store'};
 let user:StoredUser|null;
 try{const jar=await cookies();user=await sessionUser(jar.get('houseos_session')?.value)}catch{return Response.json({ok:false,error:'Authentication storage unavailable; correction not attempted.'},{status:503,headers})}
 if(!user)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers});
 try{await authorizeC503Correction(user)}catch{return Response.json({ok:false,error:'Fixed C503 correction authority required.'},{status:403,headers})}
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({ok:false,error:'Same-origin correction request required.'},{status:403,headers});
 if(process.env.HOUSEOS_C503_RECONCILIATION_ENABLED!=='true')return Response.json({ok:false,error:'C503 correction disabled pending separate Control approval.'},{status:503,headers});
 const body=await request.json().catch(()=>null);
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>k!=='reason')||typeof body.reason!=='string'||body.reason.trim().length<20||body.reason.length>2000)return Response.json({ok:false,error:'Only a specific correction reason is accepted.'},{status:400,headers});
 try{return Response.json({ok:true,...await reconcileC503OriginalRequirement(user,body.reason)},{headers})}
 catch{return Response.json({ok:false,error:'Correction not confirmed. Read the original Requirement and fixed audit receipt before any retry; do not replay blindly.'},{status:409,headers})}
}
