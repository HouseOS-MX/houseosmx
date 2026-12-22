'use client';
import {useEffect,useState} from 'react';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
const peopleUrl='/api/operations/people';
const pending=new Map<string,Promise<boolean>>();
export function usePeopleTab(user:{id:string;role:string},profile:AccessProfile|null){
 const key=user?.id&&profile&&(user.role==='Front Desk Lead'&&hasPermission(profile,'HOUSE_MANAGER_DAILY')||(['Owner','General Manager'].includes(user.role)&&(hasPermission(profile,'HOUSE_OVERVIEW_VIEW')||hasPermission(profile,'HOUSE_MANAGER_DAILY'))))?user.id:'';
 const [shown,setShown]=useState('');
 useEffect(()=>{
  if(!key){setShown('');return}
  let active=true;
  const check=pending.get(key)??fetch(peopleUrl+'?access',{cache:'no-store'}).then(r=>r.ok).catch(()=>false).finally(()=>pending.delete(key));
  pending.set(key,check);
  void check.then(ok=>{if(active)setShown(ok?key:'')});
  return ()=>{active=false};
 },[key]);
 return !!key&&shown===key;
}
