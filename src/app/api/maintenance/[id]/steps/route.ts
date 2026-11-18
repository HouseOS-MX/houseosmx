import {withHumanAttribution} from '@/server/human-attribution-context';
import {saveMaintenanceStep} from '@/server/maintenance-steps';
import {isProviderUnavailableError,providerUnavailableResponse} from '@/server/provider-errors';
export const runtime='nodejs';
export const POST=withHumanAttribution(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
 try{
  const text=await request.text();if(Buffer.byteLength(text)>8000)return Response.json({ok:false,error:'Repair-step request is too large.'},{status:413});
  let input;try{input=JSON.parse(text);}catch{return Response.json({ok:false,error:'Invalid repair-step request.'},{status:400});}
  return await saveMaintenanceStep((await params).id,input);
 }catch(error){if(isProviderUnavailableError(error))return providerUnavailableResponse(error);return Response.json({ok:false,error:'Step save outcome is unconfirmed. Refresh or retry the same saved action; no automatic retry was made.'},{status:503,headers:{'cache-control':'no-store'}});}
});
