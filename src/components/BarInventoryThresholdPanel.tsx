"use client";

import {useMemo,useState} from "react";
import {barInventoryThresholdMap,evaluateBarInventoryStatus,type BarInventoryOperationalStatus} from "@/domain/bar-inventory-standard";
import {useBarInventoryStandard} from "@/lib/use-bar-inventory-standard";
import styles from "./BarInventoryThresholdPanel.module.css";

type InventoryItem={
  uuid:string;
  supplyId:string|null;
  name:string;
  category:string|null;
  currentCountPresentation:number;
  presentationName:string|null;
  presentationUnit:string|null;
};

type Props={items:InventoryItem[];propertyId?:string};
type Edit={minimum:string;ideal:string};

const qty=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
const labels:Record<BarInventoryOperationalStatus,string>={NEGATIVE:"NEGATIVE",OUT:"OUT",BELOW_MIN:"BELOW MIN",BELOW_IDEAL:"BELOW PAR",THRESHOLDS_NOT_SET:"NO STANDARD",OK:"OK"};
const unitFor=(item:InventoryItem)=>item.presentationName||item.presentationUnit||"presentation";
const stateClass=(status:BarInventoryOperationalStatus)=>status==="NEGATIVE"||status==="OUT"?styles.critical:status==="BELOW_MIN"||status==="BELOW_IDEAL"?styles.watch:status==="OK"?styles.ok:styles.unknown;

export function BarInventoryThresholdPanel({items,propertyId}:Props){
  const {state,sync,permissions,beginDraft,saveThreshold,clearThreshold,discardDraft,publish}=useBarInventoryStandard(propertyId);
  const [query,setQuery]=useState("");
  const [edits,setEdits]=useState<Record<string,Edit>>({});
  const [notice,setNotice]=useState("");
  const publishedMap=useMemo(()=>barInventoryThresholdMap(state.published),[state.published]);
  const draftMap=useMemo(()=>barInventoryThresholdMap(state.draft),[state.draft]);
  const visible=useMemo(()=>{const q=query.trim().toLowerCase();return items.filter(item=>!q||`${item.name} ${item.category||""}`.toLowerCase().includes(q));},[items,query]);
  const busy=sync.status!=="SYNCED";
  const unsaved=Object.keys(edits).length>0;
  const forgetEdit=(uuid:string)=>setEdits(current=>{const next={...current};delete next[uuid];return next;});
  const editFor=(item:InventoryItem):Edit=>edits[item.uuid]??(()=>{const threshold=draftMap.get(item.uuid)??publishedMap.get(item.uuid);return{minimum:threshold?String(threshold.minimum):"",ideal:threshold?String(threshold.ideal):""};})();
  const setEdit=(uuid:string,base:Edit,patch:Partial<Edit>)=>setEdits(current=>({...current,[uuid]:{...(current[uuid]??base),...patch}}));
  const start=async()=>{const result=await beginDraft();setEdits({});setNotice(result.ok?"Draft opened. Published thresholds continue to drive alerts until you publish.":result.error);};
  const save=async(item:InventoryItem)=>{const edit=editFor(item);if(edit.minimum.trim()===""||edit.ideal.trim()===""){setNotice(`${item.name}: enter both minimum and PAR / ideal.`);return;}const minimum=Number(edit.minimum),ideal=Number(edit.ideal);const result=await saveThreshold({supplyUuid:item.uuid,supplyId:item.supplyId,name:item.name,unitLabel:unitFor(item),minimum,ideal});forgetEdit(item.uuid);setNotice(result.ok?`${item.name}: saved to the shared property draft.`:`Not saved: ${result.error}`);};
  const clear=async(item:InventoryItem)=>{const result=await clearThreshold(item.uuid);if(result.ok){setEdits(current=>{const next={...current};delete next[item.uuid];return next;});setNotice(`${item.name}: removed from the draft standard.`);}else setNotice(result.error);};
  const doPublish=async()=>{const result=await publish();if(result.ok){setEdits({});setNotice("Inventory standard published. Live alerts now use the new thresholds.");}else setNotice(result.error);};
  const doDiscard=async()=>{const result=await discardDraft();if(result.ok){setEdits({});setNotice("Draft discarded. The published standard was not changed.");}else setNotice(result.error);};

  return <section className={`card ${styles.panel}`}>
    <div className={styles.header}>
      <div><span className={styles.eyebrow}>HOUSE OS BAR INVENTORY STANDARD</span><h3>Minimum + PAR thresholds</h3><p>Parrot supplies the live on-hand count. Only a <strong>published House OS standard</strong> drives low-stock alerts. Thresholds use the same presentation quantity shown by Parrot.</p></div>
      <div className={styles.versionBlock}><b>{state.published?`PUBLISHED v${state.published.version}`:"NO PUBLISHED STANDARD"}</b><span>{state.published?`${state.published.thresholds.length} thresholds · ${state.published.publishedBy||"House OS"}`:"Start a draft to define policy"}</span>{state.draft&&<em>DRAFT v{state.draft.version} · {state.draft.thresholds.length} thresholds</em>}</div>
    </div>

    <div className={styles.toolbar}>
      <input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search supply or category…"/>
      {!state.draft?permissions.edit&&<button className="btn primary" disabled={busy} onClick={start}>Start threshold draft</button>:<>{permissions.publish&&<button className="btn primary" disabled={busy||unsaved||!state.draft.thresholds.length} onClick={doPublish}>Publish v{state.draft.version}</button>}{permissions.edit&&<button className="btn" disabled={busy} onClick={doDiscard}>Discard draft</button>}</>}
    </div>
    {notice&&<p className={styles.notice}>{notice}</p>}
    {sync.message&&<p role="alert" className={styles.notice}>{sync.message}</p>}
    {unsaved&&<p className={styles.notice}>Unsaved input — click Save for each changed supply before publishing. Other users see the saved draft.</p>}
    {sync.status==="SYNCED"&&!permissions.edit&&<p className={styles.notice}>Read-only inventory access. Threshold editing requires BAR_STANDARDS_EDIT.</p>}
    <div className={styles.legend}><span>Minimum = intervention point</span><span>PAR / ideal = desired replenished level</span><span>Draft values do not affect live alerts until published</span></div>

    <div className={styles.tableWrap}><table><thead><tr><th>Supply</th><th>Parrot on hand</th><th>Published standard</th><th>Draft threshold</th><th>Live state</th><th>Action</th></tr></thead><tbody>{visible.map(item=>{const published=publishedMap.get(item.uuid),edit=editFor(item),status=evaluateBarInventoryStatus(item.currentCountPresentation,published);return <tr key={item.uuid}>
      <td><b>{item.name}</b><small>{item.category||"Uncategorized"}</small></td>
      <td><b>{qty.format(item.currentCountPresentation)}</b><small>{unitFor(item)}</small></td>
      <td><b>{published?`${qty.format(published.minimum)} / ${qty.format(published.ideal)}`:"— / —"}</b><small>{published?`min / PAR · ${published.unitLabel}`:"not published"}</small></td>
      <td>{state.draft?permissions.edit?<div className={styles.thresholdInputs}><label>MIN<input disabled={busy} type="number" min="0" step="any" value={edit.minimum} onChange={event=>setEdit(item.uuid,edit,{minimum:event.target.value})}/></label><label>PAR<input disabled={busy} type="number" min="0" step="any" value={edit.ideal} onChange={event=>setEdit(item.uuid,edit,{ideal:event.target.value})}/></label></div>:<span>{draftMap.has(item.uuid)?`${qty.format(draftMap.get(item.uuid)!.minimum)} / ${qty.format(draftMap.get(item.uuid)!.ideal)}`:"— / —"}</span>:<span className={styles.readOnly}>{permissions.edit?"Open a draft to edit":"No working draft"}</span>}</td>
      <td><span className={`${styles.state} ${stateClass(status)}`}>{labels[status]}</span></td>
      <td>{state.draft&&permissions.edit?<div className={styles.rowActions}><button className="btn" disabled={busy} onClick={()=>save(item)}>Save</button>{draftMap.has(item.uuid)&&<button className="btn" disabled={busy} onClick={()=>clear(item)}>Clear</button>}</div>:<span className={styles.readOnly}>Read only</span>}</td>
    </tr>})}{visible.length===0&&<tr><td colSpan={6} className={styles.empty}>No supplies match this search.</td></tr>}</tbody></table></div>
    <div className={styles.footer}><span>Sync: {sync.status.replaceAll("_"," ")}</span><span>Current quantity remains Parrot source truth · policy remains House OS source truth</span></div>
  </section>;
}
