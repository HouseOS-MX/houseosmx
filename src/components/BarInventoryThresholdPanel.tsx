"use client";

import {useMemo,useState} from "react";
import {barInventoryThresholdMap,evaluateBarInventoryStatus,type BarInventoryOperationalStatus} from "@/domain/bar-inventory-standard";
import type {useBarInventoryStandard} from "@/lib/use-bar-inventory-standard";
import styles from "./BarInventoryThresholdPanel.module.css";
import {barConfirmedUnit,barUnitConfirmationTargets,barUnitLabel,type BarCountUnit} from '@/domain/bar-count-units';

type InventoryItem={uuid:string;supplyId:string|null;name:string;category:string|null;currentCountPresentation:number;presentationName:string|null;presentationUnit:string|null};
type Props={items:InventoryItem[];standard:ReturnType<typeof useBarInventoryStandard>};
type Edit={minimum:string;ideal:string};
const qty=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
const labels:Record<BarInventoryOperationalStatus,string>={NEGATIVE:"NEGATIVE",OUT:"OUT",BELOW_MIN:"BELOW MIN",BELOW_IDEAL:"BELOW PAR",THRESHOLDS_NOT_SET:"NO STANDARD",OK:"OK"};
const unitFor=(item:InventoryItem)=>item.presentationName||item.presentationUnit||"presentation";
const stateClass=(status:BarInventoryOperationalStatus)=>status==="NEGATIVE"||status==="OUT"?styles.critical:status==="BELOW_MIN"||status==="BELOW_IDEAL"?styles.watch:status==="OK"?styles.ok:styles.unknown;

export function BarInventoryThresholdPanel({items,standard}:Props){
  const {state,sync,permissions,saveThreshold}=standard;
  const [query,setQuery]=useState("");
  const [edits,setEdits]=useState<Record<string,Edit>>({});
  const [notice,setNotice]=useState("");
  const [priceConfirmed,setPriceConfirmed]=useState<Record<string,boolean>>({});
  const savedMap=useMemo(()=>barInventoryThresholdMap(state.published),[state.published]);
  const visible=useMemo(()=>{const q=query.trim().toLowerCase();return items.filter(item=>!q||`${item.name} ${item.category||""}`.toLowerCase().includes(q));},[items,query]);
  const busy=sync.status!=="SYNCED";
  const unsaved=Object.keys(edits).length>0;
  const editFor=(item:InventoryItem):Edit=>edits[item.uuid]??(()=>{const threshold=savedMap.get(item.uuid);return{minimum:threshold?String(threshold.minimum):"",ideal:threshold?String(threshold.ideal):""};})();
  const setEdit=(uuid:string,base:Edit,patch:Partial<Edit>)=>setEdits(current=>({...current,[uuid]:{...(current[uuid]??base),...patch}}));
  const save=async(item:InventoryItem)=>{
    const edit=editFor(item);
    if(edit.minimum.trim()===""||edit.ideal.trim()===""){setNotice(`${item.name}: enter both MIN and PAR.`);return;}
    const result=await saveThreshold({supplyUuid:item.uuid,supplyId:item.supplyId,name:item.name,unitLabel:unitFor(item),minimum:Number(edit.minimum),ideal:Number(edit.ideal)});
    if(result.ok)setEdits(current=>{const next={...current};delete next[item.uuid];return next;});
    setNotice(result.ok?`${item.name}: MIN/PAR saved. Live inventory now uses these values.`:`${item.name}: not saved. ${result.error}`);
  };
  const confirm=async(item:InventoryItem,unit:BarCountUnit)=>{
    const costConfirmed=priceConfirmed[item.uuid]??savedMap.get(item.uuid)?.unitConfirmation?.pricePerUnitConfirmed??false;
    const result=await standard.confirmUnit(item.uuid,unit,costConfirmed);
    setNotice(result.ok?`${item.name}: ${barUnitLabel(unit)} saved and confirmed. Raw Parrot values are unchanged.${costConfirmed?'':' Price unit remains unconfirmed; its cost estimate is unavailable.'}`:`${item.name}: unit save unconfirmed. ${result.error}`);
  };

  return <section className={`card ${styles.panel}`}>
    <div className={styles.header}>
      <div><span className={styles.eyebrow}>HOUSE OS BAR INVENTORY</span><h3>MIN + PAR thresholds</h3><p>Edit a supply and click <strong>SAVE</strong>. Saved thresholds apply immediately across this property. Parrot supplies the on-hand count.</p></div>
      <div className={styles.versionBlock}><b>{state.published?`${state.published.thresholds.length} supplies configured`:"No thresholds configured"}</b><span>Shared property thresholds</span></div>
    </div>
    <div className={styles.toolbar}><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search supply or category…"/></div>
    {notice&&<p role="status" className={styles.notice}>{notice}</p>}
    {sync.message&&<p role="alert" className={styles.notice}>{sync.message}</p>}
    {unsaved&&<p className={styles.notice}>Unsaved input — click SAVE for each changed supply.</p>}
    {sync.status==="SYNCED"&&!permissions.edit&&<p className={styles.notice}>Read-only inventory access.</p>}
    <div className={styles.legend}><span>MIN = intervention point</span><span>PAR = desired replenished level</span><span>PAR must be at least MIN · both must be zero or greater</span></div>
    <div className={styles.tableWrap}><table><thead><tr><th>Supply</th><th>Parrot on hand</th><th>Saved MIN / PAR</th>{permissions.edit&&<th>Edit MIN / PAR</th>}<th>Live state</th>{permissions.edit&&<th>Action</th>}</tr></thead><tbody>{visible.map(item=>{const saved=savedMap.get(item.uuid),edit=editFor(item),status=evaluateBarInventoryStatus(item.currentCountPresentation,saved);return <tr key={item.uuid}>
      <td><b>{item.name}</b><small>{item.category||"Uncategorized"}</small></td>
      <td><b>{qty.format(item.currentCountPresentation)}</b><small>{barConfirmedUnit(item,saved)?barUnitLabel(barConfirmedUnit(item,saved)!.unit):unitFor(item)}</small></td>
      <td><b>{saved?`${qty.format(saved.minimum)} / ${qty.format(saved.ideal)}`:"— / —"}</b><small>{barConfirmedUnit(item,saved)?barUnitLabel(barConfirmedUnit(item,saved)!.unit):saved?saved.unitLabel:"not configured"}</small></td>
      {permissions.edit&&<td><div className={styles.thresholdInputs}><label>MIN<input aria-label={`${item.name} MIN`} disabled={busy} type="number" min="0" step="any" value={edit.minimum} onChange={event=>setEdit(item.uuid,edit,{minimum:event.target.value})}/></label><label>PAR<input aria-label={`${item.name} PAR`} disabled={busy} type="number" min="0" step="any" value={edit.ideal} onChange={event=>setEdit(item.uuid,edit,{ideal:event.target.value})}/></label></div></td>}
      <td><span className={`${styles.state} ${stateClass(status)}`}>{labels[status]}</span></td>
      {permissions.edit&&<td><button className="btn" disabled={busy} onClick={()=>save(item)}>SAVE</button>{barUnitConfirmationTargets[item.uuid]?.supplyId===item.supplyId&&saved&&<details><summary>Confirm {barUnitLabel(barUnitConfirmationTargets[item.uuid].unit)}</summary><p>Confirms stock, MIN/PAR and purchasing units for this exact supply. No volume or contents-per-box conversion. Raw source numbers and prices are retained.</p><label><input type="checkbox" aria-label={`${item.name} price is per confirmed unit`} disabled={busy} checked={priceConfirmed[item.uuid]??saved.unitConfirmation?.pricePerUnitConfirmed??false} onChange={event=>setPriceConfirmed(current=>({...current,[item.uuid]:event.target.checked}))}/>I have verified that the existing Parrot price is per {barUnitConfirmationTargets[item.uuid].unit==='BOX'?'box':'bottle'}. Leave unchecked if unknown.</label><button className="btn" disabled={busy} onClick={()=>confirm(item,barUnitConfirmationTargets[item.uuid].unit)}>Save unit confirmation</button>{saved.unitConfirmation&&<small>{saved.unitConfirmation.actor.actorName} · {saved.unitConfirmation.confirmedAt}</small>}</details>}</td>}
    </tr>})}{visible.length===0&&<tr><td colSpan={permissions.edit?6:4} className={styles.empty}>No supplies match this search.</td></tr>}</tbody></table></div>
    <div className={styles.footer}><span>Sync: {sync.status.replaceAll("_"," ")}</span><span>On-hand quantity · Parrot | MIN/PAR · House OS</span></div>
  </section>;
}
