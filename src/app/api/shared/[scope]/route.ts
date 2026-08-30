import {cookies} from "next/headers";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import type {Permission} from "@/config/access/permissions";
export const runtime="nodejs";
const fixedScopes=new Set(["house","tools","control","access"]);
const housekeepingScope=/^housekeeping-\d{4}-\d{2}-\d{2}$/;
const allowedScope=(scope:string)=>fixedScopes.has(scope)||housekeepingScope.test(scope);
const scopePermission=(scope:string):Permission|null=>scope==="tools"?"TOOLS":scope==="control"?"OPERATIONS_VIEW":scope==="access"?"USER_ADMIN":housekeepingScope.test(scope)?"HOUSEKEEPING_VIEW":null;
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function authorize(scope:string){const user=await actor();if(!user)return{user:null,response:Response.json({error:"Unauthorized"},{status:401})};const permission=scopePermission(scope);if(permission&&!await userHasPermissionResolved(user,permission))return{user:null,response:permissionDenied(permission)};return{user,response:null};}
export async function GET(_request:Request,{params}:{params:Promise<{scope:string}>}){const {scope}=await params;if(!allowedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});const access=await authorize(scope);if(access.response)return access.response;const document=await getSharedDocument(scope);return Response.json(document??{scope,revision:0,state:null,updatedAt:null,updatedBy:null});}
export async function PUT(request:Request,{params}:{params:Promise<{scope:string}>}){const {scope}=await params;if(!allowedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});const access=await authorize(scope);if(access.response||!access.user)return access.response!;const body=await request.json() as {state?:unknown;expectedRevision?:number};if(typeof body.expectedRevision!=="number"||body.state===undefined)return Response.json({error:"state and expectedRevision are required."},{status:400});const result=await saveSharedDocument(scope,body.state,body.expectedRevision,access.user.displayName);if(!result.ok)return Response.json({error:"Shared state changed on another device.",current:result.current},{status:409});return Response.json(result.document);}
