'use client';
import {useEffect,useRef,useState} from 'react';

// Only match against the native screen's current, already-authorized rows.
// Late data, a stale link or a repeated ID must never land on a substitute.
export function useHandoverDestination<T>(
 kind:'shift'|'lesson'|'cleaning'|'inspection',ready:boolean,rows:T[],
 identity:(row:T)=>string[],reveal:(row:T)=>void,element:(row:T)=>HTMLElement|null,
){
 const [anchor,setAnchor]=useState('');
 const [missing,setMissing]=useState(false);
 const [selected,setSelected]=useState('');
 const [revealed,setRevealed]=useState('');
 const landed=useRef(false);
 useEffect(()=>{
  if(typeof window==='undefined')return;
  const read=()=>{
   landed.current=false;setMissing(false);setSelected('');setRevealed('');
   const hash=window.location?.hash||'';
   setAnchor(hash.startsWith('#handover-'+kind+'-')?hash:'');
  };
  read();window.addEventListener?.('hashchange',read);
  return ()=>window.removeEventListener?.('hashchange',read);
 },[kind]);
 const keys=anchor&&ready?rows.map(row=>JSON.stringify(identity(row))):[];
 const snapshot=JSON.stringify(keys);
 useEffect(()=>{
  if(!anchor||!ready||landed.current)return;
  let active=true;
  const match=async()=>{
   const entries:string[]=JSON.parse(snapshot);
   const encoder=new TextEncoder();
   const matches=await Promise.all(entries.map(async key=>{
    const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(key));
    const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    return anchor==='#handover-'+kind+'-'+digest?key:null;
   }));
   if(!active)return;
   const found=matches.filter(Boolean);
   setMissing(found.length!==1);setSelected(found.length===1?found[0]!:'');
  };
  void match().catch(()=>{if(active)setMissing(true)});
  return ()=>{active=false};
 },[anchor,kind,ready,snapshot]);
 useEffect(()=>{
  if(!selected||!ready||landed.current||missing)return;
  const index=keys.indexOf(selected);
  if(index<0||index!==keys.lastIndexOf(selected))return;
  const target=rows[index];
  // Wait for React to commit the tab or room disclosure before looking up
  // its children. A paint may run before a deferred state change commits.
  if(revealed!==selected){reveal(target);setRevealed(selected);return}
  const frame=requestAnimationFrame(()=>{
   const node=element(target);
   if(!node){setMissing(true);return}
   landed.current=true;
   node.focus({preventScroll:true});node.scrollIntoView({block:'center'});
  });
  return ()=>cancelAnimationFrame(frame);
 });
 return missing?'The linked item is no longer available here. Refresh Handover to check its current status.':'';
}
