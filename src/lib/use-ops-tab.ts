import {useEffect,useState} from 'react';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';

export const opsUrl='/api/operations/ops';
const pending=new Map<string,Promise<boolean>>();
export function useOpsTab(user:{id:string;role:string},profile:AccessProfile|null,summary=false){
 const [allowed,setAllowed]=useState('');
 const key=user?.id&&profile&&hasPermission(profile,'OPERATIONS_VIEW')&&(user.role==='Owner'||(!summary&&user.role==='General Manager'))?user.id+':'+user.role+':'+summary:'';
 useEffect(()=>{
  if(!key)return;
  let live=true;
  const check=pending.get(key)??fetch(opsUrl+'?access'+(summary?'&summary':''),{cache:'no-store',signal:AbortSignal.timeout(15000)})
   .then(async r=>r.ok&&(await r.json()).enabled===true).catch(()=>false).finally(()=>pending.delete(key));
  pending.set(key,check);
  void check.then(ok=>{if(live)setAllowed(ok?key:'')});
  return ()=>{live=false};
 },[key,summary]);
 return !!key&&allowed===key;
}
