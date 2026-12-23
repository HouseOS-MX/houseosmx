"use client";
import {useCallback,useEffect,useState} from 'react';
import {useStaffDraft} from '@/lib/use-staff-draft';
import styles from './FrontDeskAnnouncement.module.css';
import {announcementUrl,channels,names,type Channel,type Announcement} from './FrontDeskAnnouncement';

export function FrontDeskAnnouncementEditor(){
  return <section className="card tool-full" aria-label="House announcements">
    <div className="cardhead"><h3>House announcements</h3></div>
    <p>Each message scrolls on Front Desk and House Overview. Empty rows stay hidden.</p>
    {channels.map(channel=><MessageRow key={channel} channel={channel}/>)}
    <div className={styles.legend} aria-label="Announcement colors">
      <span className={styles.desk}>Charcoal · Front Desk</span>
      <span className={styles.bar}>Green · Bar</span>
      <span className={styles.owner}>Red · {names.owner}</span>
    </div>
  </section>;
}

function MessageRow({channel}:{channel:Channel}){
  const url=announcementUrl+'?channel='+channel;
  const [saved,setSaved]=useState<Announcement|null>(null);
  const [feedback,setFeedback]=useState('');
  const [busy,setBusy]=useState(false);
  const draft=useStaffDraft(channel==='desk'?'front-desk-announcement':channel+'-announcement');
  const read=useCallback(async(signal?:AbortSignal)=>{
    const response=await fetch(url,{cache:'no-store',signal});
    if(!response.ok)throw Error('Could not read the published announcement.');
    const announcement:Announcement=await response.json();
    if(!signal?.aborted)setSaved(announcement);
  },[url]);
  useEffect(()=>{
    const controller=new AbortController();
    void read(controller.signal).catch(()=>{if(!controller.signal.aborted)setFeedback('Could not read the published announcement.');});
    return ()=>controller.abort();
  },[read]);
  const value=draft.fields.text??saved?.text??'';
  const changed=Boolean(saved && draft.fields.revision!==undefined && String(saved.revision)!==draft.fields.revision);
  async function publish(text:string){
    if(!saved||busy||changed)return;
    setBusy(true);setFeedback('');
    try{
      const response=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,revision:saved.revision})});
      const result=await response.json();
      if(!response.ok){
        if(response.status===409)await read();
        throw Error(result.error||'Could not confirm the announcement.');
      }
      setSaved(result);
      draft.clear();
      setFeedback(result.text?'Published on Front Desk and House Overview.':'Removed from Front Desk and House Overview.');
    }catch(error){setFeedback(error instanceof Error?error.message:'Save unconfirmed. Reopen Messages to check.');}
    finally{setBusy(false);}
  }
  return <div className={styles.row} role="group" aria-label={names[channel]}>
    <label className={styles[channel]} htmlFor={channel+'-announcement'}>{names[channel]}</label>
    <textarea id={channel+'-announcement'} rows={2} maxLength={240} value={value} disabled={busy||!saved}
      onChange={e=>{draft.update({text:e.target.value,revision:draft.fields.revision??String(saved?.revision)});setFeedback('');}}/>
    {changed&&<p>Current announcement: {saved?.text||'None'} <button className="btn" onClick={()=>draft.update({revision:String(saved?.revision)})}>Keep my edit</button> <button className="btn" onClick={()=>draft.clear()}>Use current message</button></p>}
    <div className="actions"><button className="btn primary" disabled={!saved||busy||changed||!value.trim()||value.trim()===saved.text} onClick={()=>void publish(value)}>Publish announcement</button>
    {saved?.text&&<button className="btn" disabled={busy||changed} onClick={()=>void publish('')}>Remove announcement</button>}</div>
    {(feedback||draft.error)&&<p role="status">{feedback||draft.error}</p>}
  </div>;
}
