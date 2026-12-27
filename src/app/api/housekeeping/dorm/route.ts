import {authorizeDataAccess} from '@/server/data-access';
import {hasPermission} from '@/config/access/permissions';
import {planDormReview,readDormDay} from '@/server/dorm-inspection';
import {saveSharedDocument} from '@/server/house-store';

export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
export async function GET(){
 const auth=await authorizeDataAccess(['FRONT_DESK_VIEW']);
 if('response' in auth)return auth.response;
 if(!hasPermission(auth.profile,'BED_READY_VERIFY')&&!hasPermission(auth.profile,'BED_READY_REJECT'))return new Response(null,{status:403});
 const {rooms,day,expectedRevision:revision}=await readDormDay();
 return Response.json({rooms,day,revision},{headers});
}

// Rechecks are available after the last bed leaves the queue. They can never
// release, reject or rewrite a bed. The initial result requires a live turnover.
export async function POST(request:Request){
 const auth=await authorizeDataAccess(['FRONT_DESK_VIEW']);
 if('response' in auth)return auth.response;
 const body=await request.json().catch(()=>null);
 if(!body||typeof body.room!=='string'||!['FAIL','RECHECK'].includes(body.action))return new Response(null,{status:400});
 if(!hasPermission(auth.profile,body.action==='FAIL'?'BED_READY_REJECT':'BED_READY_VERIFY'))return new Response(null,{status:403});
 const book=await readDormDay(),last=book.rooms[body.room];
 if(!last||!last.workId)return Response.json({error:'Refresh the dorm inspection.'},{status:409});
 let plan;
 try{plan=planDormReview(book,body.room,last.workId,body,auth.user,body.action,
  typeof body.reason==='string'?body.reason.slice(0,500):undefined);}
 catch(e){return Response.json({error:(e as Error).message},{status:409});}
 const {scope,state,expectedRevision}=plan.write;
 const saved=await saveSharedDocument(scope,state,expectedRevision,auth.user.displayName);
 if(!saved.ok)return Response.json({error:'Dorm inspection changed. Refresh before retrying.'},{status:409});
 return Response.json({review:plan.review},{headers});
}
