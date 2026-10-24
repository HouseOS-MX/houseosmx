import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {drinkCounterAccessDenial} from '@/server/drink-counter-access';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
 const denial=await drinkCounterAccessDenial();
 if(denial)return denial;
 // The game remains private and same-origin; commands require authenticated server authority.
 const html=await readFile(path.join(process.cwd(),'src/server/assets/world-at-the-bar.html'),'utf8');
 return new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-frame-options':'SAMEORIGIN','content-security-policy':"frame-ancestors 'self'",'x-content-type-options':'nosniff'}});
}
