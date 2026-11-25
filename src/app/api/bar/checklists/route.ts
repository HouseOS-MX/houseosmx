import {BarChecklistError} from '@/domain/bar-checklists';
import {readBarChecklist,completeBarChecklist} from '@/server/bar-checklists';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {isProviderUnavailableError,providerUnavailableResponse} from '@/server/provider-errors';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function safe(action:()=>Promise<Response>){try{return await action();}catch(error){if(error instanceof BarChecklistError)return Response.json({ok:false,error:error.message},{status:error.status,headers:{'cache-control':'no-store'}});if(isProviderUnavailableError(error))return providerUnavailableResponse(error);return Response.json({ok:false,error:'Saved checklist unavailable or save outcome unconfirmed. Refresh the saved list before retrying.'},{status:503,headers:{'cache-control':'no-store'}});}}
export const GET=(request:Request)=>safe(()=>readBarChecklist(request));
export const POST=withHumanAttribution((request:Request)=>safe(()=>completeBarChecklist(request)));
