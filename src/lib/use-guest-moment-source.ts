'use client';
import {useEffect,useMemo,useState} from 'react';
import {useFrontDeskBirthdaySource} from '@/components/FrontDeskBirthdaySource';
import {type BirthdaySnapshot} from '@/domain/front-desk-birthdays';
import {mergeBirthdayPlanning} from './guest-birthday-continuity';

type Brief=Pick<BirthdaySnapshot,'birthdayPlanning'>;
/** Reuse the released birthday lifecycle. Optional party enrichment never gates source cards. */
export function useGuestMomentSource(_pathname:string,date:string,allowed:boolean){
 const source=useFrontDeskBirthdaySource(date);
 const [brief,setBrief]=useState<Brief|null>(null);
 useEffect(()=>{
  setBrief(null);
  if(!allowed)return;
  let active=true,inFlight=false;const controller=new AbortController();
  const load=async()=>{if(inFlight)return;inFlight=true;try{
   const response=await fetch('/api/operations/daily-brief?date='+encodeURIComponent(date),{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
   const body=await response.json();
   if(active&&response.ok&&body?.ok&&body.snapshot?.date===date)setBrief(body.snapshot.data?.guests??null);
  }catch{/* Optional party context cannot discard canonical birthday evidence. */}finally{inFlight=false}};
  void load();const timer=window.setInterval(()=>void load(),60_000);
  return()=>{active=false;controller.abort();window.clearInterval(timer)};
 },[date,allowed]);
 const current=allowed?source.value:null,base=allowed?source.value??source.lastConfirmed??null:null;
 const data=useMemo(()=>base?{...base,birthdayPlanning:mergeBirthdayPlanning({live:base.birthdayPlanning,prior:brief?.birthdayPlanning,birthdays:base.upcomingBirthdays??[]})}:null,[base,brief]);
 return {data,current,phase:allowed?source.phase:'RESTRICTED',message:allowed?source.message:'Guest Moments are restricted.',confirmedAt:source.confirmedAt};
}
