'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {DORM_STANDARD,type TurnoverAcceptanceCriterionId as Check} from '@/domain/turnover-acceptance';
import {missingInspectionChecks} from '@/domain/private-room-inspection';
import {type RoundBed} from '@/domain/dorm-round';
import {DormSection} from './DormInspection';
import {TurnoverAcceptanceChecklist} from './TurnoverAcceptanceChecklist';
import styles from './FrontDeskCommand311.module.css';
import type {ComponentProps} from 'react';

type Shared=ComponentProps<typeof DormSection>['bed'];
type Props={
  beds:RoundBed[]; shared:Shared; expanded:boolean; open:(open:boolean)=>void;
  canStage:boolean; canVerify:boolean; busy:boolean; saving:boolean;
  issueActions:(bed:RoundBed)=>ReactNode;
  failRoom?:(bed:RoundBed)=>void;
  submit:(beds:RoundBed[],checks:Check[])=>Promise<void>;
};

export function DormRound({beds,shared,expanded,open,canStage,canVerify,busy,saving,issueActions,failRoom,submit}:Props){
  const first=beds[0].item;
  const room=shared.input.room.slice(5);
  const [picked,setPicked]=useState<string[]|null>(null);
  const [checks,setChecks]=useState<Check[]>([]);
  const [issue,setIssue]=useState<string>();
  const target=beds.find(b=>b.binding===issue);
  // Freeze the set on the first check. Arrivals, changed assignments and
  // reworked beds never inherit checks recorded before they were available.
  const selected=beds.filter(b=>!b.hold&&(picked?picked.includes(b.binding):!b.rework));
  const keys=selected.map(b=>b.binding);
  const numbers=selected.map(b=>b.item.bedNumber).join(', ');
  const eligibleKey=JSON.stringify(keys);
  useEffect(()=>{
    if(!picked||saving)return;
    const remaining=JSON.parse(eligibleKey) as string[];
    if(!remaining.length&&picked.length){setChecks([]);setPicked(null);}
    else if(remaining.length!==picked.length)setPicked(remaining);
  },[picked,eligibleKey,saving]);
  useEffect(()=>{if(!target)setIssue(undefined);},[target]);
  const missing=missingInspectionChecks(checks,DORM_STANDARD);
  const canEdit=canStage&&!saving&&selected.length>0;
  function toggle(_:string,id:Check){
    if(!canEdit)return;
    setPicked(keys);
    setChecks(old=>old.includes(id)?old.filter(c=>c!==id):[...old,id]);
  }
  function include(bed:RoundBed){
    if(keys.includes(bed.binding)){
      if(keys.length===1)setChecks([]);
      setPicked(keys.filter(key=>key!==bed.binding));
    }else if(!checks.length)setPicked([...keys,bed.binding]);
    setIssue(undefined);
  }
  return <details className={styles.inspectionDisclosure} open={expanded}
    onToggle={event=>{if(event.target===event.currentTarget)open(event.currentTarget.open);}}>
    <summary data-testid={'inspection-summary-'+first.id}>
      <b>Dorm {room} · {beds.length===1?'Bed':'Beds'} {beds.map(b=>b.item.bedNumber).join(', ')}</b>
      <span>{saving?'Saving inspections…':checks.length+' / 28 checks'}{beds.length!==selected.length?' · '+(beds.length-selected.length)+' separate':''}</span>
    </summary>
    {expanded&&<div className={styles.round} id={'inspection-'+first.id} tabIndex={-1}>
      <strong>{numbers?'Inspect '+(selected.length===1?'bed ':'beds ')+numbers:'No beds selected'}</strong>
      <p>Check each item on every listed bed. Select a bed to flag an issue or set it aside.</p>
      <div className={styles.bedPicks}>
        {beds.map(b=><button type="button" className="btn" key={b.item.id} disabled={busy}
          data-testid={'dorm-bed-'+b.item.id} aria-expanded={target===b}
          onClick={()=>setIssue(target===b?undefined:b.binding)}>
          Bed {b.item.bedNumber} · {b.hold||(keys.includes(b.binding)?b.rework?'Rechecking':'Included':b.rework?'Needs rework':'Separate')}
        </button>)}
      </div>
      {beds.filter(b=>b.rework).map(b=><p className={styles.inspectionFailure} key={b.binding}>Bed {b.item.bedNumber} · {b.rework}</p>)}
      {target&&<section className={styles.bedIssue} aria-label={'Bed '+target.item.bedNumber+' actions'}>
        <b>Bed {target.item.bedNumber} · {target.item.dueAt}</b>
        {!target.hold&&canStage&&<button type="button" className="btn" disabled={busy||(!keys.includes(target.binding)&&!!checks.length)}
          onClick={()=>include(target)}>{keys.includes(target.binding)?'Set aside for later':target.rework?'Reinspect after correction':'Include in inspection'}</button>}
        {!target.hold&&!keys.includes(target.binding)&&!!checks.length&&<p>Finish this inspection before adding another bed.</p>}
        {issueActions(target)}
        <button type="button" className="btn" onClick={()=>setIssue(undefined)}>Close bed options</button>
      </section>}
      {selected.length>0&&<>
        <div className={styles.verificationRow}>
          <TurnoverAcceptanceChecklist workId={first.id} standard={DORM_STANDARD} accepted={checks} disabled={!canEdit} onCheck={toggle}/>
          <DormSection bed={shared} disabled={!canEdit}
            onFail={failRoom&&!busy?()=>failRoom(selected[0]):undefined}/>
        </div>
        <div className={styles.roundSubmit}>
          <div><b>{selected.length===1?'Bed':'Beds'} {numbers}</b>
            <small>{missing.length?missing.length+' checks remaining':!shared.ready?'Dorm inspection required':!canVerify?'Sign-off unavailable':target?'Close bed options before saving':'All checks complete'}</small>
          </div>
          <button type="button" className="btn primary" data-testid={'turnover-verify-'+first.id}
            disabled={busy||!canVerify||!canEdit||!!target||!!missing.length||!shared.ready}
            onClick={()=>void submit(selected,checks)}>
            {saving?'Saving…':'Verify '+selected.length+(selected.length===1?' bed':' beds')}
          </button>
        </div>
      </>}
    </div>}
  </details>;
}
