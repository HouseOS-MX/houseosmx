import type {ThreeSOverview} from '@/server/three-s-read';
import {MANUAL_PREFIX} from './manual-signals';

// Broad summaries retain real count inputs, never source identity, allegations or actors.
// Automatic records and their calculations pass through byte-for-byte.
export function restrictManualSignalDetails<T extends Pick<ThreeSOverview,'signals'|'signalRequirements'>>(model:T,canReadDetails=false):T{
 if(canReadDetails)return model;
 const manualIds=new Set(model.signals.filter(s=>s.signal_key.startsWith(MANUAL_PREFIX)||s.metrics_json.manual!==undefined).map(s=>s.id));
 return {...model,signals:model.signals.map((signal,index)=>manualIds.has(signal.id)?{
  id:'restricted-manual-'+index,signal_key:MANUAL_PREFIX+'restricted:'+index,detected_at:'',
  signal_type:'ANOMALY',polarity:'RISK',domain:signal.domain,title:'Management review required',
  summary:'Manual signal details are restricted to authorized management.',severity:signal.severity,confidence:null,
  status:signal.status,standard_id:null,subject_type:null,subject_id:null,occurrence_count:1,
  evidence_json:[],source_json:[],metrics_json:{restricted:true},
 }:signal),signalRequirements:model.signalRequirements.filter(row=>!row.signal_id||!manualIds.has(row.signal_id))};
}
