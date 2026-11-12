import {apapacho} from '@/config/properties/apapacho';
import type {CloudbedsWorkItem} from './cloudbeds-work';

/** FD/HK copy only. Canonical source, demand, deadlines and release gates stay unchanged. */
export function departureQueuePresentation(item:CloudbedsWorkItem,sourceDate:string,at=new Date()):{dueAt:string;outcome:string;upcoming?:boolean}{
 const original={dueAt:item.dueAt,outcome:item.outcome};
 if(item.kind!=='RECONCILE'||item.readinessReason!=='DEPARTURE'||item.workReleased!==false
  ||item.mappingConfidence==='UNMAPPED'||!item.id.startsWith(`departure-reconcile-${sourceDate}-`)
  ||!Number.isFinite(at.getTime()))return original;
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at);
 const value=(key:string)=>parts.find(p=>p.type===key)?.value||'';
 if(`${value('year')}-${value('month')}-${value('day')}`!==sourceDate)return original;
 const [hour,minute]=apapacho.operatingRhythm.checkout.split(':').map(Number),normal=hour*60+minute;
 if(!Number.isInteger(normal)||normal<0||normal>=1440)return original;
 const approved=item.departureReleaseMinute;
 const due=typeof approved==='number'&&Number.isInteger(approved)&&approved>=0&&approved<1440?Math.max(normal,approved):normal;
 if(Number(value('hour'))*60+Number(value('minute'))>=due)return original;
 const clock=`${String(Math.floor(due/60)).padStart(2,'0')}:${String(due%60).padStart(2,'0')}`;
 return{dueAt:`Await checkout · ${clock}`,outcome:'Scheduled departure today. Cloudbeds still reports checked in; Cleaning remains protected until confirmed checkout.',upcoming:true};
}

export function partitionDepartureQueue(items:readonly CloudbedsWorkItem[],sourceDate:string,at=new Date()){
 const upcoming:CloudbedsWorkItem[]=[],actionable:CloudbedsWorkItem[]=[],clocks:string[]=[];
 for(const item of items){const view=departureQueuePresentation(item,sourceDate,at);if(view.upcoming){upcoming.push(item);clocks.push(view.dueAt.split(' · ')[1]);}else actionable.push(item);}
 return{upcoming,actionable,nextCheckout:clocks.sort()[0]||null};
}
