import {dayAfterTime,eventStage,shiftDay,stages,validDay,type Stage} from './event-board';
import {eventLocalBounds} from './event-day-sheet';
import type {ReviewIssue} from './brief-review-types';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from './tools';

const plain=(text='')=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const preview=(row:EventDepartmentWork)=>row.task?.trim().slice(0,68)||row.department;
const display=(stamp:string)=>stamp.replace('T',' ');

// Compare CDMX wall times. Relative deadlines have day precision, so two actions
// on the same day are only out of sequence if both specify an actual time.
function deadline(row:EventDepartmentWork,date?:string){
 if(row.scheduledAt){
  const [day,time]=row.scheduledAt.split('T');
  return validDay(day)&&clock.test(time)&&row.scheduledAt.length===16?row.scheduledAt:undefined;
 }
 const days=row.daysBefore??0;
 if(date&&Number.isInteger(days)&&days>0&&days<=3650)return shiftDay(date,-days);
}
function later(a:string,b:string){
 const size=Math.min(a.length,b.length);
 return a.slice(0,size)>b.slice(0,size);
}

const promotion=/\b(promot\w*|advertis\w*|publish\w*|post|display|promocion\w*|publica\w*|anuncia\w*|difund\w*|anuncios?|flyers?|posters?|cartel\w*)\b/;
const commitment=/\b(confirm\w*|finali[sz]\w*|agree\w*|approv\w*|fix|set|lock|close|verify|aproba\w*|acord\w*|cerrar|fijar|definir|validar|precios? finales?)\b/;
const terms=[/\b(pric\w*|cover charge|fees?|precios?|costos?|tarifas?)\b/,/\bmenus?\b/];
const milestones:[string,RegExp][]=[
 ['countdown',/\b(count\s*down|cuenta (?:regresiva|atras))\b/],
 ['dinner',/\b(dinner|cena)\b/],
 ['DJ',/\b(djs?|disc jockey)\b/],
 ['party',/\b(party|fiesta)\b/],
 ['transfer',/\b(transfers?|shuttles?|traslados?)\b/],
 ['live music',/\b(live music|musica en vivo)\b/],
 ['karaoke',/\bkaraoke\b/],
 ['trivia',/\b(trivia|quiz)\b/],
];

/** Planning advice only. Preserve the existing Day Sheet, saved assignments,
 * approved wording and completion state, even for an older or moved event. */
export function briefReviewRules(event:CalendarEvent|undefined,plan:EventPlan):ReviewIssue[]{
 const issues:ReviewIssue[]=[];
 const date=event&&validDay(event.date)?event.date:undefined;
 const bounds=event&&date&&clock.test(event.start)&&clock.test(event.end)?eventLocalBounds(event):null;
 if(bounds&&event?.endDate&&validDay(event.endDate)&&event.endDate>event.date)bounds.end=event.endDate+'T'+event.end;
 const rows=(plan.departmentWork??[]).filter(row=>row.executionRequired!==false)
  .map(row=>({row,at:deadline(row,date),task:plain(row.task)}));
 const byId=new Map(rows.map(item=>[item.row.id,item]));

 if(date&&event&&bounds){
  for(const {row,at} of rows){
   if(!at)continue;
   const suggested:Stage|undefined=at.slice(0,10)<date?'prep':at.length===10?undefined:at<bounds.start?'flight':dayAfterTime(event,at)?'after':'live';
   if(suggested&&suggested!==eventStage(event,row)){
    issues.push({key:'stage-'+row.id,severity:'warning',target:'stage',rowId:row.id,suggestedStage:suggested,
     message:'“'+preview(row)+'” is due '+display(at)+'. Use '+stages[suggested]+' or adjust its deadline.'});
   }
   for(const dep of row.dependencyIds??[]){
    const prior=byId.get(dep);
    if(prior?.at&&later(prior.at,at)){
     issues.push({key:'order-'+row.id,severity:'critical',target:'timing',rowId:row.id,
      message:'Move “'+preview(row)+'” after its prerequisite “'+preview(prior.row)+'” at '+display(prior.at)+'.'});
     break;
    }
   }
  }

  // A second on-site price check is fine if a prior approval already exists.
  // Never count the same announcement as its own independent price approval.
  const timed=rows.filter(({at})=>at&&at<=bounds.end).sort((a,b)=>a.at!.localeCompare(b.at!));
  const early=timed.filter(item=>item.at! < bounds.start);
  const ad=early.find(({task,row})=>promotion.test(task+' '+plain(row.workstream||''))||row.department==='Marketing'&&/\b(announcement|announce|share|difusion)\b/.test(task));
  if(ad?.at){
   const approvals=timed.filter(({task,row})=>row!==ad.row&&commitment.test(task)&&!promotion.test(task));
   // Menu approval and pricing may be separate tasks. Link to the first
   // unaddressed deadline and recompute after each correction.
   const late=terms.map(term=>approvals.find(item=>term.test(item.task)))
    .find(item=>item?.at&&later(item.at,ad.at!));
   if(late)issues.push({key:'promotion-order',severity:'warning',target:'timing',rowId:late.row.id,
    message:'Promotion is due '+display(ad.at)+' before “'+preview(late.row)+'”. Confirm '+(terms[1].test(late.task)?'the menu':'prices')+' first.'});
  }
 }

 // Recognize explicit promises only. A publicity task or an excluded item
 // cannot supply a missing live cue. Templates have no absolute show window.
 const promise=plain([plan.guestPromise||event?.promise,...(plan.experienceStandards??[])].join(' '))
  .replace(/\b(no|without|sin) (formal |a |una? )?(dinner|cena|dj|countdown|party|fiesta|shuttle|transfer|live music)\b/g,'');
 const execution=rows.filter(({row,at})=>event&&bounds
   ?at&&at>=bounds.start&&at<=bounds.end&&eventStage(event,row)==='live'&&row.phase!=='AFTER'
   :row.stage?row.stage==='live':row.phase==='DURING');
 for(const [name,pattern] of milestones){
  if(!pattern.test(promise))continue;
  const midnight=name==='countdown'&&bounds&&/\b(midnight|medianoche|00:00|12\s*a\.?m)\b/.test(promise);
  // Compare a clock only when it is attached to this milestone. In
  // particular, avoid borrowing a DJ time for dinner in the same sentence.
  const cue=bounds&&new RegExp(pattern.source+'(?: (?:service|set|atmosphere|starts?|begins?|inicia|empieza))? (?:at |from |a las |desde las )?([01]?\\d|2[0-3]):([0-5]\\d)\\b(?! *[ap]\\.?m)').exec(promise);
  const hhmm=cue?cue.slice(-2).join(':').padStart(5,'0'):undefined;
  const cues=execution.filter(({task})=>pattern.test(task));
  if(cues.some(({at})=>midnight?at&&/T(?:23:5[5-9]|00:00)$/.test(at):!hhmm||at?.endsWith('T'+hhmm)))continue;
  issues.push({key:'promise-'+name,severity:'warning',target:'add',
   message:midnight?'The brief promises a midnight countdown. Add a live cue between 23:55 and 00:00.':
    hhmm?'The brief promises '+name+' at '+hhmm+'. Add a live cue at that time or revise the promise.':
    'The brief mentions '+name+'. Add a '+(bounds?'timed ':'')+'live action for it or revise the promise.'});
 }

 const fallback=(plan.contingencies??[]).map(t=>plain(t).trim())
  .filter(t=>t&&!/^(none|tbd|tbc|pending|n\/?a|pendiente|ningun[ao]?|por definir|por confirmar|sin definir|[-?. ]+)[.!]?$/.test(t)).join(' ');
 if(!fallback){
  issues.push({key:'backup',severity:'critical',target:'contingencies',
   message:'Add a backup plan, who can pause the event and whom to contact in an emergency.'});
 }else if(!(/\b(emergenc\w*|incident\w*|security|seguridad|911|guardia|manager|gerente|supervisor|paramedic\w*|first aid)\b/.test(fallback)&&
   /\b(call\w*|contact\w*|escalat\w*|alert\w*|notify|evacua\w*|pause|stop|halt|llam\w*|avisar|suspender|911|lead)\b/.test(fallback))){
  issues.push({key:'emergency',severity:'warning',target:'contingencies',
   message:'Check the emergency handoff. Identify who can stop the event and who responds.'});
 }
 if(fallback&&event&&/\b(rooftop|terrace|outdoors?|azotea|terraza|aire libre)\b/.test(plain(event.location))&&
   (!/\b(weather|rain|storm|wind|clima|lluvia|viento|tormenta)\b/.test(fallback)||
    /\b(if confirmed|if available|por confirmar|si se confirma)\b/.test(fallback))&&
   !/\b(cancel\w*|postpone|delay opening|aplazar|posponer|suspender)\b/.test(fallback)){
  issues.push({key:'weather',severity:'warning',target:'contingencies',
   message:'Confirm an alternate space for bad weather or specify who will postpone or cancel.'});
 }
 return issues;
}
