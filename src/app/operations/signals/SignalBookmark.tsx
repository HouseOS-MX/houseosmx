'use client';
import {useEffect} from 'react';

// Bookmarks from the guest panels can target records inside a folded group.
export function SignalBookmark(){
 useEffect(()=>{
  function reveal(){
   const hash=window.location.hash;
   if(!hash.startsWith('#signal-'))return;
   const node=document.getElementById(hash.slice(1));
   if(!node)return;
   for(let p:HTMLElement|null=node;p;p=p.parentElement){
    if(p instanceof HTMLDetailsElement)p.open=true;
   }
   node.scrollIntoView({block:'center'});
  }
  reveal();
  window.addEventListener('hashchange',reveal);
  return ()=>window.removeEventListener('hashchange',reveal);
 },[]);
 return null;
}
