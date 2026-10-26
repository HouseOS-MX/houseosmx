import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {manualSignalAuthority,readSignalWorkspace,readSignalDetail,operateManualSignal} from '@/server/manual-signals';
import {ManualSignalError,SIGNAL_PROPERTY,uuid} from '@/domain/manual-signals';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
function failure(e:unknown){return Response.json({ok:false,error:e instanceof ManualSignalError?e.message:'Signal service is unavailable. Keep your entries; no save is confirmed.'},{status:e instanceof ManualSignalError?e.status:503,headers});}
async function access(){const user=await sessionUser((await cookies()).get('houseos_session')?.value);if(!user)throw new ManualSignalError('Authentication required.',401);const authority=await manualSignalAuthority(user);if(!authority.read)throw new ManualSignalError('Authorized management access to Apapacho is required.',403);return {user,authority};}
export async function GET(request:Request){try{const {user,authority}=await access(),q=new URL(request.url).searchParams,id=q.get('id');if(q.has('propertyId')&&q.get('propertyId')!==SIGNAL_PROPERTY)throw new ManualSignalError('Only Apapacho is available.',403);return Response.json({ok:true,actorUserId:user.id,authority,...(id?{detail:await readSignalDetail(uuid(id,'Signal ID'),Number(q.get('historyPage'))||0)}:{workspace:await readSignalWorkspace(Number(q.get('page'))||0)})},{headers});}catch(e){return failure(e);}}
async function post(request:Request){try{
 const {user,authority}=await access();
 const origin=request.headers.get('origin'),host=request.headers.get('host')||new URL(request.url).host,protocol=request.headers.get('x-forwarded-proto')||new URL(request.url).protocol.replace(':','');
 if(!origin||new URL(origin).origin!==protocol+'://'+host)throw new ManualSignalError('Same-origin signal actions are required.',403);
 if(Number(request.headers.get('content-length')||0)>256000)throw new ManualSignalError('Signal evidence is too large.',413);
 const text=await request.text();if(text.length>200000)throw new ManualSignalError('Signal evidence is too large.',413);
 let input:unknown;try{input=JSON.parse(text);}catch{throw new ManualSignalError('A valid signal command is required.');}
 if(!input||typeof input!=='object'||(input as Record<string,unknown>).expectedActorId!==user.id)throw new ManualSignalError('The signed-in account changed. These entries were not submitted by another identity.',403);
 return Response.json({ok:true,...await operateManualSignal(input,user,authority)},{headers});
 }catch(e){return failure(e);}}
export const POST=withHumanAttribution(post);
