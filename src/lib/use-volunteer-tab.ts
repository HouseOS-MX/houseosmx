'use client';
import {useState,useEffect} from 'react';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {volunteerUrl} from '@/domain/volunteers';
const pending=new Map<string,Promise<boolean>>();
export function useVolunteerTab(user:{id:string;role:string},profile:AccessProfile|null){
 const key=user?.id&&profile&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW')&&['Owner','General Manager','Operations Manager'].includes(user.role)?user.id:'';
 const [authorized,setAuthorized]=useState('');
 useEffect(()=>{
  if(!key){setAuthorized('');return}
  let live=true;
  const check=pending.get(key)??fetch(volunteerUrl+'?access',{cache:'no-store'}).then(r=>r.ok).catch(()=>false).finally(()=>pending.delete(key));
  pending.set(key,check);
  void check.then(ok=>{if(live)setAuthorized(ok?key:'')});
  return ()=>{live=false};
 },[key]);
 return !!key&&authorized===key;
}
