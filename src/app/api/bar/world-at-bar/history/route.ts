import {authorizeWorldBar,worldBarResponseError} from '@/server/world-at-bar-access';
import {readWorldBarHistory} from '@/server/world-bar-history';
import {WorldBarError} from '@/domain/world-at-bar';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 try{const access=await authorizeWorldBar(request);return Response.json({ok:true,history:await readWorldBarHistory(access.propertyId)},{headers:{'cache-control':'private, no-store'}});}
 catch(error){return worldBarResponseError(error instanceof WorldBarError?error:new WorldBarError('Historical game evidence is unavailable.',503));}
}
