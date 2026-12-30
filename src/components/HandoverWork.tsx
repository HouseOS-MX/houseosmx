'use client';
import {Fragment,useCallback,useEffect,useImperativeHandle,useRef,useState,type Ref} from 'react';
import {useAccessSession} from './AccessGate';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {pollVisibleSource} from '@/lib/poll-visible-source';
import {actionLabels,viewLabels,workGroups,type WorkAction,type WorkBoard,type WorkRow,type WorkView} from '@/domain/handover-work';
import styles from './HandoverWork.module.css';

export type SectionActions={start:(sectionId:string)=>void;show:(row:WorkRow)=>void};
type DayEditor={actions:Ref<SectionActions>;titles:Map<string,string>;onBoard:(data:WorkBoard|null)=>void};
type Props={dayEditor?:DayEditor;personalTransfers?:boolean;day?:string;initial?:WorkView;onAccepted?:()=>void;transferTargets?:ReadonlySet<string>};
type Period=WorkRow['period'];
function centerAction(form:HTMLFormElement|null){
 form?.scrollIntoView?.({block:'center'});
}
const periods:Period[]=['Current','Upcoming','Past events','Past reminders','History'];
function revealTransfer(id:string){
 const details=document.getElementById('requirement-transfers') as HTMLDetailsElement|null;
 const item=document.getElementById('transfer-'+id) as HTMLDetailsElement|null;
 if(!details||!item)return;
 details.open=true;
 item.open=true;
 item.querySelector('summary')?.focus({preventScroll:true});
 item.scrollIntoView({block:'start'});
}
function openPersonalTransfers(){
 const section=document.getElementById('personal-transfers') as HTMLDetailsElement|null;
 if(section)section.open=true;
}
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=(s:string)=>s.length===10?s:clock.format(new Date(s));
const age=(minutes:number)=>minutes<60?minutes+'m':minutes<1440?Math.floor(minutes/60)+'h':Math.floor(minutes/1440)+'d';
const feedback:Record<WorkAction|'create'|'requirement',string>={
 create:'Assigned. You can follow this task until it is verified.',assign:'Assignment saved.',handoff:'Handoff sent. The current owner stays responsible until acceptance.',
 accept:'Handoff accepted. The original deadline stays in place.',decline:'Declined. The original owner remains responsible.',withdraw:'Request withdrawn.',
 block:'Blocker saved.',resume:'Blocker cleared.',note:'Update saved.',submit:'Result submitted for review.',verify:'Verified and closed. Find this in History.',
 return:'Sent back to the owner.',link:'Linked to this day. The original record controls completion.',follow:'Added to Following.',requirement:'Ownership accepted.'
};
const nextStep:Partial<Record<WorkRow['source'],string>>={
 Maintenance:'Record the fix and evidence on the ticket. Verify the repair there before closing.',
 'Guest Care':'Open the original record to check the instructions and record the guest outcome.',
 Requirement:'Check the required evidence and record progress on the original requirement.',
 Marketing:'Review the assigned deliverable and save the result in Marketing.',
 Bar:'Complete each remaining check on the Bar checklist.',
 Training:'Open your assigned module and record progress in My Training.',
};
const prompts:Partial<Record<WorkAction,string>>={block:'What is blocking the work? Who can help?',handoff:'What does the next person need to do?',return:'What still needs to be done?',decline:'Why can’t you take this over?',submit:'What was done and how did you check?',note:'What changed?'};

export default function HandoverWork(props:Props){
 const {user,profile,verification}=useAccessSession();
 if(verification!=='AUTHENTICATED'||!profile||!user)return null;
 return <Board {...props} key={JSON.stringify([clientSecurityIdentity(user,profile),props.day,props.initial])}/>;
}
function Board({day,dayEditor,initial='mine',onAccepted,personalTransfers,transferTargets}:Props){
 const url='/api/handover/work'+(day?'?day='+day:'');
 const [data,setData]=useState<WorkBoard|null>(null);
 const [view,setView]=useState<WorkView>(initial),[period,setPeriod]=useState<Period>('Current');
 const [search,setSearch]=useState(''),[person,setPerson]=useState(''),[filter,setFilter]=useState('All');
 const [linking,setLinking]=useState(false),[creating,setCreating]=useState(false);
 const [limit,setLimit]=useState(24),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false),[focus,setFocus]=useState('');
 const [edit,setEdit]=useState<{key:string;version:string;action:WorkAction}|null>(null);
 const version=useRef(0),working=useRef(false),mounted=useRef(true);
 const draft=useStaffDraft('handover-new:'+day);
 const read=useCallback(async(signal?:AbortSignal)=>{
  const token=++version.current;
  const current=()=>mounted.current&&!signal?.aborted&&token===version.current;
  setLoading(true);
  try{
   const response=await fetch(url,{cache:'no-store',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});
   const result=await response.json();
   if(!current())return;
   if(!response.ok||!result?.ok||!Array.isArray(result.board?.rows))throw Error();
   setData(result.board);setError('');return result.board as WorkBoard;
  }catch{if(current()){setData(null);setError('Work unavailable. Refresh before relying on this list.');}}
  finally{if(current())setLoading(false);}
 },[url]);
 useEffect(()=>{
  mounted.current=true;
  const cancel=pollVisibleSource(60000,async signal=>{if(!working.current)await read(signal)});
  const refresh=()=>{if(!working.current)void read()};
  window.addEventListener?.('handover-changed',refresh);
  return ()=>{mounted.current=false;version.current++;cancel();window.removeEventListener?.('handover-changed',refresh);};
 },[read]);
 function resetFilters(){
  setPerson('');setSearch('');setLimit(24);setFilter('All');setEdit(null);setFocus('');
 }
 const report=dayEditor?.onBoard;
 useEffect(()=>{report?.(data)},[report,data]);
 const sectionName=dayEditor?.titles.get(draft.fields.sectionId);
 useImperativeHandle(dayEditor?.actions??null,()=>({
  start(sectionId){
   if(!data?.canCreate||working.current)return;
   const prior=draft.read();
   setNotice('');setCreating(true);setLinking(false);
   if(Object.keys(prior).length&&prior.sectionId!==sectionId)
    setError('Another follow-up is in progress. Finish or cancel it first.');
   else{draft.change('sectionId',sectionId);setError('')}
   requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('#follow-ups form input')?.focus());
  },
  show(row){
   if(working.current)return;
   resetFilters();setLinking(false);setPeriod(row.period);setFocus(row.key);
   requestAnimationFrame(()=>{
    const item=document.querySelector<HTMLDetailsElement>('#follow-ups details[data-highlight=true]');
    if(item&&item.dataset.key===row.key){item.open=true;item.scrollIntoView({block:'center'});item.querySelector('summary')?.focus({preventScroll:true})}
   });
  }
 }));
 const selected=data?.views.includes(view)?view:data?.views[0]||'mine';
 async function save(action:WorkAction|'create'|'requirement',row?:WorkRow,fields?:FormData){
  if(working.current)return;
  working.current=true;version.current++;setBusy(true);setError('');setNotice('');
  try{
   const req=action==='requirement';
   const body=req?{type:'ACCEPT_TRANSFER',note:'Accepted from Handover'}:action==='create'?
    {action,...draft.read(),operationId:draft.operationId()}:{action,key:row?.key,version:row?.version,...Object.fromEntries(fields||[])};
   const res=await fetch(req?'/api/requirements/'+encodeURIComponent(row!.requirementId!):url,{
    method:req?'PATCH':'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)
   });
   const result=await res.json();
   if(!mounted.current)return;
   if(!res.ok||!result?.ok){
    if(res.status===401||res.status===403||res.status===409)await read();
    if(mounted.current)setError(!req&&typeof result?.error==='string'?result.error:'Update unconfirmed. Refresh and check before retrying.');
    return;
   }
   if(action==='create'){draft.clear();setCreating(false)}
   setNotice(feedback[action]);setEdit(null);
   if(req)onAccepted?.();
   const fresh=await read();
   if(!fresh||!mounted.current)return;
   const key=result.key||row?.key,found=fresh.rows.find(r=>r.key===key);
   if(!found&&action!=='decline'&&action!=='withdraw'){
    setError('Saved, but the result is outside this list. Refresh and check its source.');return;
   }
   if(action==='link'||action==='create')setLinking(false);
   if(found){
    resetFilters();setFocus(key);setPeriod(found.period);
    if(!found.views.includes(selected))setView(found.views[0]);
   }
  }catch{if(mounted.current)setError('Save unconfirmed. Refresh before trying again.');}
  finally{working.current=false;if(mounted.current){setBusy(false);setLoading(false)}}
 }
 const confirmation=useRef<HTMLParagraphElement>(null);
 useEffect(()=>{if(notice&&!busy)confirmation.current?.scrollIntoView({block:'center'});},[notice,busy]);
 const pool=data?.rows||[];
 const active=pool.filter(r=>day?linking?r.actions.includes('link'):r.linkedDay===day:r.views.includes(selected));
 const reports=selected==='team'&&!day?data?.team||[]:[];
 // A team change can remove a selected person or department while the
 // board is open. Never keep filtering by a value the controls can't show.
 const selectedPerson=reports.some(p=>p.id===person)?person:'';
 const scope=active.filter(r=>!selectedPerson||r.reports.includes(selectedPerson));
 const allFilters=['All','Incoming','Overdue','Blocked','Needs owner',...Array.from(new Set(scope.map(r=>r.source))).sort()];
 const appliedFilter=allFilters.includes(filter)?filter:'All';
 useEffect(()=>{
  if(!data)return;
  if(person&&!selectedPerson){setPerson('');setFilter('All');setSearch('');setLimit(24)}
  else if(filter!==appliedFilter){setFilter('All');setLimit(24)}
 },[data,person,selectedPerson,filter,appliedFilter]);
 const matching=scope.filter(r=>r.period===period&&(appliedFilter==='All'||appliedFilter==='Overdue'&&r.overdue||appliedFilter==='Blocked'&&r.blocked||
   appliedFilter==='Incoming'&&r.incoming||appliedFilter==='Needs owner'&&r.owner==='Unassigned'||appliedFilter===r.source)
  &&[r.title,r.managerSection?.title,r.department,r.owner,r.requester,r.source,r.status,r.next,r.due,r.occurrenceDate,r.outcome,r.ownerRole,r.briefingTeam].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 // Keep each task in one group. A saved item is brought to the front
 // without making a duplicate or hiding it beyond the first page.
 const buckets=new Map<string,WorkRow[]>();
 for(const r of matching){
  const group=r.group||'';
  if(!buckets.has(group))buckets.set(group,[]);
  const rows=buckets.get(group)!;
  if(r.key===focus)rows.unshift(r);else rows.push(r);
 }
 const first=matching.find(r=>r.key===focus)?.group;
 const order=first?[first,...workGroups.filter(g=>g!==first)]:workGroups;
 const visible=[...order,''].flatMap(g=>buckets.get(g)||[]).slice(0,limit);
 const viewCount=(v:WorkView)=>pool.filter(r=>r.views.includes(v)&&r.period===period).length;
 const options=data?.recipients.map(p=><option key={p.id} value={p.id}>{p.name}</option>);
 const partial=!!data?.issues.length;
 return <section className={styles.board} aria-label={day?'House Manager follow-ups':'Connected work'} id={day?'follow-ups':'work-list'} aria-busy={loading||busy}>
  <header className={styles.header}>
   {personalTransfers?<h1>Your handover</h1>:<h2>{day?'Follow-ups':'Work list'}</h2>}
   <div className={styles.actions}>
    {day&&data?.canCreate&&<>
     <button type="button" className="btn primary" onClick={()=>setCreating(!creating)}>{creating?'Hide form':'New follow-up'}</button>
     <button type="button" className="btn" onClick={()=>{setLinking(!linking);resetFilters();setPeriod('Current')}}>{linking?'Back to this day':'Link existing'}</button>
    </>}
    <button className="btn" type="button" disabled={busy||loading} onClick={()=>{onAccepted?.();void read()}}>{loading?'Refreshing…':'Refresh'}</button>
   </div>
  </header>
  {day&&creating&&data?.canCreate&&<form className={styles.form} onSubmit={e=>{e.preventDefault();void save('create')}}>
   {sectionName&&<div className={styles.wide}><strong>{sectionName} · {day}</strong><br/><small>Describe the next action for staff. The section note stays in House Manager.</small></div>}
   <label className={styles.wide}>Required outcome<input required autoFocus maxLength={180} placeholder="What needs to be done?" value={draft.fields.title||''} onChange={e=>draft.change('title',e.target.value)}/></label>
   <label>Assign to<select required value={draft.fields.recipient||''} onChange={e=>draft.change('recipient',e.target.value)}><option value="">Choose staff</option>{options}</select></label>
   <label>Due · Mexico City<input type="datetime-local" required value={draft.fields.due||''} onChange={e=>draft.change('due',e.target.value)}/></label>
   <label className={styles.wide}>Blocker, if any<input maxLength={500} placeholder="Leave blank if work can start" value={draft.fields.note||''} onChange={e=>draft.change('note',e.target.value)}/></label>
   <small className={styles.wide}>Use staff-safe details. Keep private guest information in Guest Care.</small>
   <div className={styles.actions}><button className="btn primary" type="submit" disabled={busy}>Assign follow-up</button><button type="button" disabled={busy} className="btn" onClick={()=>{draft.clear();setCreating(false)}}>Cancel</button></div>
   {draft.error&&<p role="alert">{draft.error}</p>}
  </form>}
  {notice&&<p ref={confirmation} role="status" className={styles.success}>{notice}</p>}
  {error&&<p role="alert" className={styles.alert}>{error}</p>}
  {data&&<>
   {!day&&<div className={styles.tabs} role="group" aria-label="View work">
    {data.views.map(v=><button type="button" key={v} aria-pressed={selected===v} onClick={()=>{setView(v);resetFilters();setNotice('')}}>{viewLabels[v]} <b>{viewCount(v)}</b></button>)}
   </div>}
   {day&&linking&&<strong>Choose an existing task to follow here</strong>}
   {!day&&!data.bound&&<p>Personal work needs an active login linked in People.</p>}
   {partial&&<details className={styles.issue}><summary>Partial coverage · {data.issues.length} to check</summary>{data.issues.map(i=><div key={i}>{i}</div>)}</details>}
   {!day&&selected==='team'&&!!data.missingManagers&&<p>
    <a className="btn" href="/operations/people?reports=missing">Review missing managers in People · {data.missingManagers}</a>
   </p>}
   {!!reports.length&&<div className={styles.people}>{[...reports].map(p=><button key={p.id} type="button" aria-pressed={selectedPerson===p.id} onClick={()=>{resetFilters();setPerson(selectedPerson===p.id?'':p.id);setNotice('')}}>{p.name} · {active.filter(r=>r.reports.includes(p.id)&&r.period===period).length}</button>)}</div>}
   {!day&&selected==='team'&&!reports.length&&<p>Direct reports come from People › Reports to.</p>}
   <div className={styles.subbar}>
    <div className={styles.periods}>{periods.map(p=>{
     const count=scope.filter(r=>r.period===p).length;
     if(!count&&period!==p&&p!=='Current'&&p!=='History')return null;
     return <button key={p} type="button" aria-pressed={period===p} onClick={()=>{setPeriod(p);setFilter('All');setSearch('');setLimit(24);setFocus('');setEdit(null);setNotice('')}}>{p} · {count}</button>
    })}</div>
    <div className={styles.search}>
     <input aria-label="Search tasks" type="search" placeholder="Search work" value={search} onChange={e=>{setSearch(e.target.value);setLimit(24)}}/>
     <select aria-label="Filter work" value={appliedFilter} onChange={e=>{setFilter(e.target.value);setLimit(24)}}>{allFilters.map(f=><option key={f} value={f}>{f==='All'?'All work':f==='Event'?'Events & activities':f}</option>)}</select>
    </div>
   </div>
   {(appliedFilter!=='All'||search.trim())&&<div className={styles.filterNotice}>
    <span role="status">{matching.length} of {scope.filter(r=>r.period===period).length} shown</span>
    <button className="btn" type="button" onClick={()=>{setSearch('');setFilter('All');setLimit(24)}}>Clear filters</button>
   </div>}
   {period==='Past events'&&<small>These items remain open from earlier events. Check the original record for the result.</small>}
   {period==='Past reminders'&&<small>Earlier bar targets and Guest Moments. Review the original record before taking action.</small>}
   {period==='History'&&<small>Verified follow-ups appear here. Other completed work stays in its original history.</small>}
   {!visible.length&&<p className={styles.empty}>{partial?'No matching items in the available records.':day&&!linking?'No follow-ups in this view for '+day+'.':'No matching items in this view.'}</p>}
   {visible.map((r,index)=>{
    const editing=edit?.key===r.key?edit:null;
    const recipient=editing?.action==='assign'||editing?.action==='handoff';
    const prompt=editing&&prompts[editing.action];
    const act=(action:WorkAction)=>setEdit({key:r.key,action,version:r.version});
    const personalGuest=personalTransfers&&r.source==='Guest Care'&&r.href?.startsWith('/operations/staff-overview/handoff/');
    const desk=r.source==='Event'&&r.href?.startsWith('/app');
    const requirement=r.source==='Event'&&r.href?.startsWith('/operations/requirements/');
    const sourceLabel=r.source!=='Event'?r.source:requirement?'requirement':desk?'Front Desk':r.briefingTeam?'team briefing':'Event Command';
    const role=r.ownerRole||(r.source==='Marketing'?r.briefingTeam:undefined);
    const origin=r.source==='Event'?(desk?'Front Desk':requirement?'Requirement':r.href?'Event Command':'Event'):r.source;
    const context=[origin==='Requirement'?null:origin,r.occurrenceDate,r.department,role,r.managerSection?.title,r.managerSection&&r.linkedDay]
     .filter((part,i,parts)=>part&&parts.findIndex(p=>p?.trim().toLowerCase()===part.trim().toLowerCase())===i).join(' · ');
    return <Fragment key={r.key}>
    {r.group&&visible[index-1]?.group!==r.group&&<h3 className={styles.groupHeading} data-group={r.group}>{r.group} <b>{buckets.get(r.group)?.length}</b></h3>}
    <details className={styles.task} data-highlight={focus===r.key} data-key={r.key}>
     <summary>
      <span className={styles.main}>
       <small>{context}{r.priority==='CRITICAL'||r.priority==='HIGH'?' · '+r.priority:''}</small>
       <strong>{personalGuest?'Guest Care · assigned follow-up':r.title}</strong>
       <span>{r.owner}{r.returnOwner?' · Return follow-up by '+r.returnOwner:''}{r.scheduledOwner?' · From Schedule':''}{r.next?' → '+r.next:''}{period!=='Past reminders'&&r.age!==null&&!r.closed?' · Open '+age(r.age):''}</span>
      </span>
      <span className={styles.when} data-late={(r.overdue&&period!=='Past reminders')||!!r.blocked||r.priority==='CRITICAL'}>
       <b>{r.incoming?'Accept handoff':r.status}</b>
       {period!=='Past reminders'&&<span>{r.due?(r.overdue?'Overdue · ':'Due ')+stamp(r.due):'Time unconfirmed'}</span>}
       {r.gap&&!(r.gap==='Needs owner'&&r.owner==='Unassigned')&&<small>{r.gap}</small>}
      </span>
     </summary>
     <div className={styles.body}>
      {r.outcome&&r.outcome!==r.title&&<div><b>Expected result</b> · {r.outcome}</div>}
      {r.blocked&&<div className={styles.alert}>Blocked · {r.blocked}</div>}
      {r.requester&&<div>Requested by {r.requester}</div>}
      {r.next&&<div>{r.owner} stays responsible until {r.next} accepts.</div>}
      {r.suggestion&&<div>Suggested from Schedule · {data.recipients.find(p=>p.id===r.suggestion)?.name}</div>}
      {r.history.length>0&&<details><summary>Updates · {r.history.length}</summary><ol className={styles.history}>{r.history.map((h,i)=><li key={i}><time>{stamp(h.at)}</time> <b>{h.actor}</b> · {h.label}{h.note&&' · '+h.note}</li>)}</ol></details>}
      {r.source==='House Manager'&&!r.closed&&<div>{r.actions.includes('submit')?'Submit what you did and how you checked it. A second person verifies the result.':r.status==='Awaiting verification'?'Check the submitted evidence under Updates before closing or sending back.':null}</div>}
      {r.href&&nextStep[r.source]&&period!=='Past reminders'&&<div>{nextStep[r.source]}</div>}
      {r.source==='Event'&&<div>
       {desk?(r.briefingTeam?'After speaking to the team, tick the briefing check in Front Desk.':'Complete this check in Front Desk.'):
        requirement?'Review the linked requirement. Front Desk checks belong to the event’s operating day.':
        !r.href?(r.department==='Front Desk'&&r.briefingTeam?'Ask Front Desk to confirm the briefing on the operating day.':'Ask the duty lead to check the event and your access.'):
        r.briefingTeam?'After speaking to the team, the event lead or planner confirms the briefing in Event Command → Team briefings. Notes are optional.':
        'Complete this task on the Day Sheet in Event Command.'}
       {r.actions.includes('submit')&&' Submit result only sends an update for review.'}
      </div>}
      {r.source!=='Event'&&r.source!=='House Manager'&&!r.href&&!r.closed&&<small>Ask the duty lead to confirm the record or arrange access.</small>}
      <div className={styles.actions}>
       {r.href&&!(day&&r.source==='House Manager')&&<a className={'btn '+(r.source!=='House Manager'&&!r.incoming?'primary':'')} href={personalGuest?'#personal-transfers':r.href} onClick={personalGuest?openPersonalTransfers:undefined}>Open {sourceLabel}</a>}
       {r.requirementId&&transferTargets?.has(r.requirementId)&&<button type="button" className="btn" onClick={()=>revealTransfer(r.requirementId!)}>Transfer details</button>}
       {r.incoming&&r.requirementId&&personalTransfers&&!personalGuest&&<a className="btn" href="#personal-transfers" onClick={openPersonalTransfers}>Review transfer</a>}
       {!personalTransfers&&r.incoming&&r.requirementId&&!r.actions.includes('accept')&&<button type="button" className="btn primary" disabled={busy} onClick={()=>void save('requirement',r)}>Accept ownership</button>}
       {r.actions.filter(a=>!day||!linking||a==='link').map(a=><button key={a} type="button" className={'btn '+(['assign','accept','submit','verify','link'].includes(a)?'primary':'')} disabled={busy} onClick={()=>act(a)}>{actionLabels[a]}</button>)}
      </div>
      {editing&&<form ref={centerAction} className={styles.form} key={editing.action} onSubmit={e=>{e.preventDefault();if(editing.version===r.version)void save(editing.action,r,new FormData(e.currentTarget))}}>
       {recipient&&<label>Receiver<select required name="recipient" defaultValue={editing.action==='assign'?r.suggestion||'':''}><option value="">Choose staff</option>{options}</select></label>}
       {prompt&&<label className={styles.wide}>{prompt}<textarea required maxLength={500} rows={2} name="note"/></label>}
       {editing.version!==r.version&&<p role="alert">Work changed. Reopen this action.</p>}
       <div className={styles.actions}><button className="btn primary" type="submit" disabled={busy||editing.version!==r.version}>Confirm {actionLabels[editing.action].toLowerCase()}</button>
       <button className="btn" type="button" disabled={busy} onClick={()=>setEdit(null)}>Cancel</button></div>
      </form>}
     </div>
    </details></Fragment>;
   })}
   {matching.length>limit&&<button type="button" className="btn" onClick={()=>setLimit(limit+24)}>Show more · {matching.length-limit} remaining</button>}
  </>}
 </section>;
}
