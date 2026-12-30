import {country} from './world-at-the-bar-game.mjs';
// Presentation only. Never changes counts, commands, receipts or history.
export function leaderboardLayout(width,height){
 const columns=width>=960?4:3,cell=width<700?88:64,rows=Math.max(1,Math.min(8,Math.floor(Math.max(0,height)/cell)));
 return {columns,rows,size:columns*rows};
}
export function stableCountryOrder(previous,desired){
 const eligible=new Set(desired);return [...new Set([...previous.filter(code=>eligible.has(code)),...desired])];
}
export function rankedCountryOrder(desired,rankings){
 const counts=new Map(rankings.map(row=>[row.code,row.count]));
 return [...new Set(desired)].sort((a,b)=>(counts.get(b)||0)-(counts.get(a)||0)||(country(a)?.name||a).localeCompare(country(b)?.name||b,'en')||(a<b?-1:a>b?1:0));
}
// Hold positions through the whole physical gesture and queued save burst. The
// one-shot timer only settles presentation; it never fetches or sends an action.
export function createAutomaticCountryOrder({onReady=()=>{},now=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout,quietMs=3000}={}){
 let order=[],latest=[],pending=false,idleAt=0,timer=null;const held=new Set();
 const changed=()=>order.length!==latest.length||order.some((code,i)=>code!==latest[i]);
 const cancel=()=>{if(timer!==null)clearTimer(timer);timer=null};
 function schedule(){cancel();if(!changed()||pending||held.size)return;if(now()>=idleAt)return;timer=setTimer(()=>{timer=null;onReady()},idleAt-now());}
 return{
  update(desired,waiting=false){
   latest=[...new Set(desired)];
   // A slow save must not consume the time to tap again after seeing the receipt.
   if(pending&&!waiting)idleAt=now()+quietMs;
   pending=waiting;
   if(!order.length||!pending&&!held.size&&now()>=idleAt)order=[...latest];
   else if(!pending){
    // A confirmed search result can appear immediately in a free slot.
    for(const code of latest)if(!order.includes(code))order.push(code);
   }
   schedule();return [...order];
  },
  hold(token){held.add(token);cancel()},
  release(token){if(!held.delete(token))return;idleAt=now()+quietMs;schedule()},
  interact(){idleAt=now()+quietMs;schedule()},
  releaseAll(){held.clear();idleAt=now()+quietMs;schedule()},
 };
}
export function countryPage(countries,index,size){
 const count=Math.max(1,Math.floor(size)||1),pages=Math.max(1,Math.ceil(countries.length/count));
 const page=Math.max(0,Math.min(pages-1,Math.floor(index)||0));
 return {index:page,pages,previous:page>0,next:page<pages-1,rows:countries.slice(page*count,(page+1)*count)};
}

// Preserve truthful feedback when a read refresh retains an unconfirmed action.
export function saveNotice(view,lastError=''){
 const rememberedError=view.pending?(view.error||lastError):'';
 const text=view.busy?`Saving this action; ${view.queue?.length||1} pending. Totals remain last confirmed until each receipt.`:view.error||(view.pending?(rememberedError||'Not saved / retry required. Totals remain last confirmed.'):view.snapshot?'Ready · shared totals confirmed by House OS.':'Shared game unavailable. Recording is paused.');
 return {rememberedError,text,error:view.status==='not-saved'||view.status==='unavailable'};
}

// Retained house choices may have zero drinks; only game participants are ranked.
export function availableCountryCodes(rankings,inHouse,pins,retained){
 return [...new Set([...rankings.map(row=>row.code),...(retained?inHouse.map(row=>row.code):pins)])];
}
