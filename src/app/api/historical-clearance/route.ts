import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from 'next/headers';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {ClearanceDenied} from '@/domain/historical-clearance';
import {appendHistoricalClearance} from '@/server/historical-clearance-store';
import {clearanceProperty,lodgingClearanceAssessment} from '@/server/lodging-clearance';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function access(write=false){const cookie=await cookies(),user=await sessionUser(cookie.get('houseos_session')?.value);if(!user)throw new ClearanceDenied('Authentication required.',401);const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,clearanceProperty)||!hasPermission(profile,write?'LODGING_INVENTORY_CLEARANCE':'FRONT_DESK_VIEW'))throw new ClearanceDenied(write?'LODGING_INVENTORY_CLEARANCE is required.':'Property and Front Desk access required.',403);return{user,profile};}
const fail=(e:unknown)=>Response.json({ok:false,error:e instanceof Error?e.message:'Clearance unavailable.'},{status:e instanceof ClearanceDenied?e.status:503,headers:{'cache-control':'no-store'}});
export async function GET(request:Request){try{const {user,profile}=await access();const sourceRef=new URL(request.url).searchParams.get('sourceRef')||'';if(!sourceRef||sourceRef.length>300)throw new ClearanceDenied('Exact sourceRef is required.',400);return Response.json({ok:true,...await lodgingClearanceAssessment(sourceRef,user,profile)},{headers:{'cache-control':'no-store'}});}catch(e){return fail(e);}}
async function postHandler(request:Request){try{const {user,profile}=await access(true);const body=await request.json();if(!body||(body.requestId!==undefined&&(typeof body.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.requestId)))||body.domain!=='LODGING_INVENTORY'||typeof body.sourceRef!=='string'||body.sourceRef.length>300||typeof body.reason!=='string'||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||typeof body.expectedSourceFingerprint!=='string'||!Array.isArray(body.evidenceRefs)||!body.evidenceRefs.every((x:unknown)=>typeof x==='string'))throw new ClearanceDenied('A lodging-only attestation with revision and evidence references is required.',400);
 const result=await appendHistoricalClearance({propertyId:clearanceProperty,sourceRef:body.sourceRef,domain:'LODGING_INVENTORY',actorId:user.id,profile,requestId:body.requestId,reason:body.reason,expectedRevision:body.expectedRevision,expectedSourceFingerprint:body.expectedSourceFingerprint,evidenceRefs:body.evidenceRefs},async()=>{const a=await lodgingClearanceAssessment(body.sourceRef,user,profile);if(!a.canAttest)throw new ClearanceDenied(a.warnings.join(' '));return a;});
 return Response.json({ok:true,...result,message:'Lodging-inventory attestation saved. Original verification and all other domain obligations remain unchanged.'},{headers:{'cache-control':'no-store'}});
 }catch(e){return fail(e);}}


export const POST=withHumanAttribution(postHandler);
