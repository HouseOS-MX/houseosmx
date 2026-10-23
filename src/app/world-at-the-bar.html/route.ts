import {drinkCounterAccessDenial} from '@/server/drink-counter-access';

export const runtime='nodejs';
export const dynamic='force-dynamic';
/** Old bookmarks enter the same protected House OS shell. No public game copy. */
export async function GET(_request:Request){
 const denial=await drinkCounterAccessDenial();
 if(denial)return denial;
 return new Response(null,{status:307,headers:{location:'/operations/bar/drink-counter','cache-control':'no-store'}});
}
