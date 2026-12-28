'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import type {ClockPerson} from '@/domain/time-clock';

type Directory={people:ClockPerson[];edit:boolean;device:{active:boolean;code:string}|null};
const ClockDirectory=createContext<Directory|null>(null);
const RequestCodes=createContext(()=>{});
export function ClockProfile({personId}:{personId:string}){
 const row=useContext(ClockDirectory)?.people.find(p=>p.id===personId);
 const get=useContext(RequestCodes);
 const ref=useRef<HTMLSpanElement>(null);
 useEffect(()=>{
  const details=ref.current?.closest('details');
  const opened=()=>{if(details?.open)get();};
  details?.addEventListener('toggle',opened);
  return ()=>details?.removeEventListener('toggle',opened);
 },[get]);
 if(!row)return <span hidden ref={ref}/>;
 return <span className="person-function">Time Clock · {row.code||row.kind}{row.kind==='Clock only'?' · Clock only · No login':''}</span>;
}
export function TimeClockAdmin({children,revision}:{children:ReactNode;revision:number}){
 const [open,setOpen]=useState(false),[requested,request]=useState(false);
 const get=useCallback(()=>request(true),[]);
 useEffect(()=>{if(typeof location!=='undefined'&&location.hash==='#time-clock'){setOpen(true);get();}},[get]);
 const [data,setData]=useState<Directory|null>(null),[busy,setBusy]=useState(false),[pin,setPin]=useState('');
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const [version,setVersion]=useState(0);
 const reload=useCallback(()=>setVersion(v=>v+1),[]);
 useEffect(()=>{
  if(!requested)return;
  let live=true;
  const controller=new AbortController();
  setData(null);
  void fetch('/api/time-clock/admin',{cache:'no-store',signal:controller.signal}).then(async r=>{
   if(!r.ok)throw Error();
   const body=await r.json();
   if(!Array.isArray(body.people))throw Error();
   if(live)setData(body);
  }).catch(()=>{if(live)setError('Clock codes unavailable. Refresh to try again.');});
  return ()=>{live=false;controller.abort();};
 },[version,revision,requested]);
 async function save(input:{action:'pin';pin:string}|{action:'assign';personId:string}){
  if(busy)return;
  setBusy(true);setError('');setMessage('');setPin('');
  try{
   const r=await fetch('/api/time-clock/admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
   const body=await r.json();
   if(!r.ok||!body.ok)throw Error(body.error||'Unable to confirm the change.');
   setMessage(input.action==='pin'?'PIN saved. Sign in on the iPad with the Time Clock code and the new PIN.':'Clock-only code assigned. No login access granted.');
  }catch(e){setError(e instanceof Error?e.message:'Save unconfirmed. Refresh and check.');}
  finally{setBusy(false);reload();}
 }
 return <ClockDirectory.Provider value={data}>
  <section className="card" id="time-clock" style={{marginBottom:12}}>
   <button type="button" className="btn" aria-expanded={open} onClick={()=>{setOpen(v=>!v);get();}}>Time Clock · {data?data.people.filter(p=>p.code).length+' staff codes':'Staff codes'}{data?.edit&&!data?.device?.active?' · Set device PIN':''}</button>
   {open&&<div style={{marginTop:16}}>
    {data?.edit&&<div className="cardhead"><h3>Time Clock · {data.device?'User '+data.device.code:'Device setup'}</h3>
     <label>New device PIN <input style={{fontSize:18,width:108,padding:10,borderRadius:8,border:"1px solid #a9a69f"}} type="password" autoComplete="new-password" inputMode="numeric" maxLength={4} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,''))}/></label>
     <button type="button" className="btn primary" disabled={busy||pin.length!==4} onClick={()=>void save({action:'pin',pin})}>{data.device?.active?'Change PIN and sign out devices':'Activate Time Clock'}</button>
    </div>}
    <p className="policy">The device uses a PIN. Staff enter only their own two digits. Clock-only codes cannot sign in to House OS.</p>
    {message&&<p role="status">{message}</p>}
    {error&&<p role="alert">{error} <button type="button" className="btn" onClick={()=>{setError('');reload();}}>Refresh</button></p>}
    {data&&<div style={{maxHeight:340,overflow:'auto'}}><table style={{width:'100%',textAlign:'left'}}><thead><tr><th>Staff</th><th>Code</th><th>Access</th></tr></thead><tbody>
     {data.people.map(row=><tr key={row.id}><td>{row.name}</td><td><strong>{row.code||'—'}</strong></td><td>{row.kind==='Unassigned'&&data.edit?<button className="btn" type="button" disabled={busy} onClick={()=>void save({action:'assign',personId:row.id})}>Assign clock code</button>:row.kind}</td></tr>)}
    </tbody></table></div>}
   </div>}
  </section>
  <RequestCodes.Provider value={get}>{children}</RequestCodes.Provider>
 </ClockDirectory.Provider>;
}
