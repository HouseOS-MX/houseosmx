// Only confirmed server snapshots drive counts. Device preferences and an unsaved
// retry intent are separate from (and never imported into) the canonical history.
import * as Game from './world-at-the-bar-game.mjs';
export const PREF_KEY='houseos-world-at-the-bar-shared-preferences-v1';
export const PENDING_KEY='houseos-world-at-the-bar-pending-v1';
export const MAX_PENDING=20;
export function preferences(storage){try{const p=JSON.parse(storage?.getItem(PREF_KEY)||'{}');return {pinned:Array.isArray(p.pinned)?p.pinned.filter(c=>Game.country(c)):[],pauseMotion:p.pauseMotion===true};}catch{return {pinned:[],pauseMotion:false};}}
export function savePreferences(storage,value){storage?.setItem(PREF_KEY,JSON.stringify(value));}
export function hasLegacy(storage){try{return storage?.getItem(Game.KEY)!==null||storage?.getItem(Game.LEGACY_KEY)!==null;}catch{return true;}}
export function stats(snapshot){
 if(!snapshot)return null;
 const rankings=Object.entries(snapshot.game?.counts||{}).filter(([,n])=>n>0).map(([code,count])=>({...Game.country(code),count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
 return {...snapshot.summary,total:rankings.reduce((n,r)=>n+r.count,0),countries:rankings.length,rankings,leaders:rankings.filter(r=>r.count===rankings[0]?.count),latest:Game.country(snapshot.game?.latestCountry),archiveCount:snapshot.archivedGames,legacyTotal:0};
}
export function entryFeedback(snapshot,row){return snapshot?.receipt?.gameId!==snapshot?.game?.id?`${row.name} +1 · Saved to House OS in the previous game. Another device started a new game; this entry is preserved in shared history.`:`${row.flag} ${row.name} +1 · Saved to House OS.`;}
export function closingCountdown(closing,now){
 const deadline=Date.parse(closing?.deadline),valid=Number.isFinite(deadline)&&Number.isFinite(now)&&/^\d{4}-\d{2}-\d{2}$/.test(closing?.date||'');
 if(!valid)return {text:'—',closed:false,urgent:false,label:'Closing time unavailable'};
 const seconds=Math.max(0,Math.ceil((deadline-now)/1000)),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
 const part=Game.localParts(new Date(deadline));
 return {text:[hours,minutes,seconds%60].map(v=>String(v).padStart(2,'0')).join(':'),closed:seconds===0,urgent:deadline-now>0&&deadline-now<=300000,label:`${part.year}-${part.month}-${part.day} · ${new Intl.DateTimeFormat('en-GB',{timeZone:Game.ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(deadline))} CDMX`};
}
export function createSharedGame({request=fetch,onChange=()=>{},intents,makeId=()=>crypto.randomUUID()}={}){
 let snapshot=null,status='loading',error='',queue=[],busy=false,epoch=0,reading=null,initialized=false,storageError=false;
 const waiters=new Map();
 const belongs=command=>command.expectedActorId===snapshot?.viewer.id&&(command.action==='OPEN'||command.gameId===snapshot?.game?.id);
 const canAdd=()=>initialized&&!storageError&&Boolean(snapshot?.game)&&['saved','saving'].includes(status)&&queue.length<MAX_PENDING&&queue.every(command=>command.action==='ADD'&&belongs(command));
 const view=()=>({snapshot,status,error,pending:queue[0]?{...queue[0]}:null,queue:queue.map(command=>({...command})),busy,storageError,canAdd:canAdd(),maxPending:MAX_PENDING});
 const publish=()=>onChange(view());
 // Persist before accepting a tap, and checkpoint receipts before removing it.
 // A blocked/quota-limited session store must not silently lose accepted taps.
 function checkpoint(next){
  if(!intents)throw new Error('Pending-entry storage is unavailable. Recording is paused; enable session storage and reload.');
  const value=next.length?JSON.stringify({version:2,queue:next}):null;
  if(value)intents.setItem(PENDING_KEY,value);else intents.removeItem(PENDING_KEY);
  if(intents.getItem(PENDING_KEY)!==value)throw new Error('Pending entries could not be preserved. Recording is paused; reload before continuing.');
  queue=next;
 }
 function restore(){
  if(!intents)throw new Error('Pending-entry storage is unavailable. Recording is paused; enable session storage and reload.');
  const raw=intents.getItem(PENDING_KEY);if(!raw)return;
  const saved=JSON.parse(raw),next=saved?.version===2?saved.queue:[saved];
  if(!Array.isArray(next)||!next.length||next.length>MAX_PENDING||new Set(next.map(c=>c?.requestId)).size!==next.length||next.some(c=>!c?.requestId||!c.expectedActorId||!['OPEN','ADD','UNDO','NEW_GAME','EXTEND_CLOSING'].includes(c.action)))throw new Error('Earlier pending entries could not be read safely. Preserve this tab and review before discarding.');
  queue=next;
 }
 function pendingError(){return queue.some(command=>command.expectedActorId!==snapshot?.viewer.id)?'Pending entries belong to a different recording account. Return to that account to retry; they will not move to this account.':queue.some(command=>command.action!=='OPEN'&&command.gameId!==snapshot?.game?.id)?'Pending entries belong to an earlier game. Retry their original IDs to check receipts; no entry will move to the new game.':'Earlier entries are unconfirmed. Retry their original IDs; do not enter them again.';}
 function accept(data,generation){
  if(!data?.ok||!Number.isSafeInteger(data.revision)||!data.viewer?.id||!data.summary)throw new Error('Shared response is unavailable; recording is paused.');
  if(generation!==epoch)return false;
  if(snapshot?.viewer.id===data.viewer.id&&data.revision<snapshot.revision)return false;
  snapshot=data;return true;
 }
 async function refresh(){
  if(reading||busy)return reading;
  const generation=epoch;
  reading=(async()=>{try{
   const response=await request('/api/bar/world-at-bar',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)}),data=await response.json();
   if(!response.ok){if(response.status===401||response.status===403)snapshot=null;throw new Error(data?.error||'Shared game is unavailable.');}
   if(accept(data,generation)){if(!storageError){error=queue.length?(error||pendingError()):'';status=queue.length?'not-saved':'saved';}publish();}
  }catch(e){if(generation===epoch){error=e.message||'Shared game unavailable.';status='unavailable';publish();}}finally{reading=null;}})();return reading;
 }
 async function send(){
  if(busy||!queue.length||storageError)return false;
  busy=true;status='saving';error='';publish();
  try{
   while(queue.length){
    const intent=queue[0];
    // A stale game may already contain a committed receipt, so send its exact
    // original command for deduplicated recovery. Never retarget its game ID.
    if(intent.expectedActorId!==snapshot?.viewer.id)throw new Error(pendingError());
    const generation=++epoch;
    const response=await request('/api/bar/world-at-bar',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(intent),signal:AbortSignal.timeout(25000)}),data=await response.json();
    if(!response.ok){if(response.status===401||response.status===403)snapshot=null;throw new Error(data?.error||'This action has not been confirmed.');}
    if(!data.receipt?.id||data.receipt.requestId!==intent.requestId||data.receipt.action!==intent.action||data.viewer?.id!==intent.expectedActorId||(['ADD','UNDO','EXTEND_CLOSING'].includes(intent.action)&&data.receipt.gameId!==intent.gameId))throw new Error('The saved receipt, game or signed-in account could not be confirmed. Retry the same action.');
    if(!accept(data,generation))throw new Error('A newer shared snapshot is already displayed. Refresh before continuing.');
    checkpoint(queue.slice(1));waiters.get(intent.requestId)?.(true);waiters.delete(intent.requestId);
    status=queue.length?'saving':'saved';publish();
   }
   return true;
  }catch(e){status='not-saved';error=e.message||'Not saved / retry required.';for(const resolve of waiters.values())resolve(false);waiters.clear();return false;}
  finally{busy=false;publish();}
 }
 function command(action,fields={}){
  if(!initialized||!snapshot||storageError||(action==='ADD'?!canAdd():busy||queue.length||status!=='saved'))return Promise.resolve(false);
  const intent={...fields,requestId:makeId(),action,expectedActorId:snapshot.viewer.id,gameId:snapshot.game?.id||null};
  try{checkpoint([...queue,intent]);}catch(e){storageError=true;error=e.message;status='unavailable';publish();return Promise.resolve(false);}
  const result=new Promise(resolve=>waiters.set(intent.requestId,resolve));status='saving';publish();void send();return result;
 }
 async function open(){
  if(busy)return false;
  try{restore();}catch(e){storageError=true;error=e.message;status='unavailable';}
  await refresh();initialized=true;if(!snapshot||storageError){publish();return false;}
  if(queue.length){status='not-saved';error=pendingError();publish();return false;}
  return command('OPEN');
 }
 async function discard(){if(busy)return false;try{checkpoint([]);}catch(e){error=e.message;publish();return false;}storageError=false;initialized=true;epoch++;await refresh();return true;}
 // A denied session clears visible data; an explicit retry must reverify the
 // account before checking its retained intent. Never reattribute that intent.
 async function retry(){if(!snapshot)await refresh();return send();}
 return {open,refresh,command,retry,discard,view};
}
