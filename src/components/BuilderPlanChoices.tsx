import React,{useState} from 'react';
import type {reviewBuilderPlan,PlanChoice} from '@/domain/event-builder-review';
import type {EventPlan} from '@/domain/tools';

export function BuilderPlanChoices({review,apply,cancel}:{review:ReturnType<typeof reviewBuilderPlan>;apply:(plan:EventPlan)=>void;cancel:()=>void}){
 const [choices,setChoices]=useState<PlanChoice[]>([]);
 const choose=(i:number,choice:PlanChoice)=>setChoices(previous=>{const next=previous.slice();next[i]=choice;return next});
 return <section className="card" aria-label="Review plan differences" style={{overflowWrap:'anywhere',marginBottom:12}}>
  <h3>Choose which edits to keep</h3>
  <p>Other edits will be combined in your draft. You’ll still need to save.</p>
  {review.conflicts.map((item,i)=><div key={i} className="builder-section">
   <h4>{item.label}</h4>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',gap:12}}>
    {(['mine','saved'] as const).map(choice=><div key={choice}>
     <strong>{choice==='mine'?'Your draft':'Latest saved'}</strong>
     <p style={{whiteSpace:'pre-wrap'}}>{item[choice]}</p>
     {choice==='mine'&&!item.allowMine?<p>This item was removed or changed. Copy any text you need before continuing.</p>:
      <button type="button" className={'btn'+(choices[i]===choice?' dark':'')} aria-pressed={choices[i]===choice} onClick={()=>choose(i,choice)}>{choice==='mine'?'Keep mine':'Use saved'}</button>}
    </div>)}
   </div>
  </div>)}
  <div className="actions">
   <button className="btn primary" disabled={review.conflicts.some((_,i)=>!choices[i])} onClick={()=>apply(review.apply(choices))}>Apply choices</button>
   <button className="btn" onClick={cancel}>Cancel review</button>
  </div>
 </section>;
}
