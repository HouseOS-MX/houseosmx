import {cookies} from "next/headers";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
export const runtime="nodejs";
const fixedScopes=new Set(["house","tools","control","access"]);
const housekeepingScope=/^housekeeping-\d{4}-\d{2}-\d{2}$/;
const allowedScope=(scope:string)=>fixedScopes.has(scope)||housekeepingScope.test(scope);
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
export async function GET(_request:Request,{params}:{params:Promise<{scope:string}>}){
  const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});
  const {scope}=await params;if(!allowedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});
  const document=await getSharedDocument(scope);return Response.json(document??{scope,revision:0,state:null,updatedAt:null,updatedBy:null});
}
export async function PUT(request:Request,{params}:{params:Promise<{scope:string}>}){
  const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});
  const {scope}=await params;if(!allowedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});
  const body=await request.json() as {state?:unknown;expectedRevision?:number};
  if(typeof body.expectedRevision!=="number"||body.state===undefined)return Response.json({error:"state and expectedRevision are required."},{status:400});
  const result=await saveSharedDocument(scope,body.state,body.expectedRevision,user.displayName);
  if(!result.ok)return Response.json({error:"Shared state changed on another device.",current:result.current},{status:409});
  return Response.json(result.document);
}
