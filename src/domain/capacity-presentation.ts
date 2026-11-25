import type {CapacitySignal} from './capacity-exception';
import type {CapacityControlRecord} from '@/server/capacity-control';

/** Display grouping only. Source clearance never changes an outcome or verification. */
export function capacityPresentation<T extends {record:CapacityControlRecord}>(rows:T[],sourceDate:string,signals:CapacitySignal[]){
 const ids=new Set(signals.filter(s=>s.state==='CONFIRMED_OVERBOOKING'&&s.date>=sourceDate).map(s=>s.id));
 const current=rows.filter(({record:r})=>r.sourceActive&&r.latestSignal.date>=sourceDate&&ids.has(r.signalId)).sort((a,b)=>a.record.latestSignal.date.localeCompare(b.record.latestSignal.date)||a.record.latestSignal.scope.localeCompare(b.record.latestSignal.scope));
 const currentIds=new Set(current.map(r=>r.record.id));
 const retained=rows.filter(r=>!currentIds.has(r.record.id));
 return {current,retained,sourceCleared:retained.filter(r=>!r.record.sourceActive),past:retained.filter(r=>r.record.latestSignal.date<sourceDate)};
}
