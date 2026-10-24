// Only confirmed server snapshots drive counts. Device preferences and an unsaved
// retry intent are separate from (and never imported into) the canonical history.
import * as Game from './world-at-the-bar-game.mjs';
export const PREF_KEY='houseos-world-at-the-bar-shared-preferences-v1';
export const PENDING_KEY='houseos-world-at-the-bar-pending-v1';
export function preferences(storage){try{const p=JSON.parse(storage?.getItem(PREF_KEY)||'{}');return {pinned:Array.isArray(p.pinned)?p.pinned.filter(c=>Game.country(c)):[],pauseMotion:p.pauseMotion===true};}catch{return {pinned:[],pauseMotion:false};}}
export function savePreferences(storage,value){storage?.setItem(PREF_KEY,JSON.stringify(value));}
export function hasLegacy(storage){try{return storage?.getItem(Game.KEY)!==null||storage?.getItem(Game.LEGACY_KEY)!==null;}catch{return true;}}
export function stats(snapshot){
 if(!snapshot)return null;
 const rankings=Object.entries(snapshot.game?.counts||{}).filter(([,n])=>n>0).map(([code,count])=>({...Game.country(code),count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
 return {...snapshot.summary,total:rankings.reduce((n,r)=>n+r.count,0),countries:rankings.length,rankings,leaders:rankings.filter(r=>r.count===rankings[0]?.count),latest:Game.country(snapshot.game?.latestCountry),archiveCount:snapshot.archivedGames,legacyTotal:0};
}
export function entryFeedback(snapshot,row){return snapshot?.receipt?.gameId!==snapshot?.game?.id?`${row.name} +1 · Saved to House OS in the previous game. Another device started a new game; this entry is preserved in shared history.`:`${row.flag} ${row.name} +1 · Saved to House OS.`;}
export function createSharedGame({request=fetch,onChange=()=>{},intents,makeId=()=>crypto.randomUUID()}={}){
 let snapshot=null,status='loading',error='',pending=null,busy=false,epoch=0,reading=null;
 const publish=()=>onChange({snapshot,status,error,pending,busy});
 const remember=()=>{try{if(pending)intents?.setItem(PENDING_KEY,JSON.stringify(pending));else intents?.removeItem(PENDING_KEY);}catch{/* Intent persistence is optional; a server receipt is not. */}};
 function accept(data,generation){
  if(!data?.ok||!Number.isSafeInteger(data.revision)||!data.viewer?.id||!data.summary)throw new Error('Shared response is unavailable; recording is paused.');
  if(generation!==epoch)return false;
  if((snapshot&&snapshot.viewer.id!==data.viewer.id)||(pending&&pending.expectedActorId!==data.viewer.id)){pending=null;remember();}
  if(snapshot?.viewer.id===data.viewer.id&&data.revision<snapshot.revision)return false;
  snapshot=data;return true;
 }
 async function refresh(){
  if(reading||busy)return reading;
  const generation=epoch;
  reading=(async()=>{try{
   const response=await request('/api/bar/world-at-bar',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)}),data=await response.json();
   if(!response.ok)throw new Error(data?.error||'Shared game is unavailable.');
   if(accept(data,generation)){error='';status=pending?'not-saved':'saved';publish();}
  }catch(e){if(generation===epoch){error=e.message||'Shared game unavailable.';status='unavailable';publish();}}finally{reading=null;}})();return reading;
 }
 async function send(){
  if(busy||!pending)return false;
  busy=true;status='saving';error='';const intent=pending;const generation=++epoch;publish();
  try{
   const response=await request('/api/bar/world-at-bar',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(intent),signal:AbortSignal.timeout(25000)}),data=await response.json();
   if(!response.ok)throw new Error(data?.error||'This action has not been confirmed.');
   if(!data.receipt?.id||data.receipt.action!==intent.action||data.viewer?.id!==intent.expectedActorId)throw new Error('The saved receipt or signed-in account could not be confirmed.');
   if(!accept(data,generation))throw new Error('A newer shared snapshot is already displayed. Refresh before continuing.');
   pending=null;remember();status='saved';return true;
  }catch(e){status='not-saved';error=e.message||'Not saved / retry required.';return false;}
  finally{busy=false;publish();}
 }
 function command(action,fields={}){
  if(busy||pending||!snapshot||status!=='saved')return Promise.resolve(false);
  pending={requestId:makeId(),action,expectedActorId:snapshot.viewer.id,gameId:snapshot.game?.id||null,...fields};remember();return send();
 }
 async function open(){
  await refresh();if(!snapshot)return false;
  try{const saved=JSON.parse(intents?.getItem(PENDING_KEY)||'null');if(saved?.expectedActorId===snapshot.viewer.id&&saved.requestId){pending=saved;status='not-saved';error='An earlier action is unconfirmed. Retry its original ID or discard the pending intent.';publish();return false;}if(saved){pending=null;remember();}}catch{pending=null;remember();}
  return command('OPEN');
 }
 async function discard(){if(busy)return;pending=null;remember();epoch++;await refresh();}
 return {open,refresh,command,retry:send,discard,view:()=>({snapshot,status,error,pending,busy})};
}
