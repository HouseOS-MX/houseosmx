import {projectOperationalGuestSignals,type OperationalGuestSignal,type OperationalGuestStandard} from './guest-experience-pulse';

/** Minimal server read: no allegation text, evidence, guest/source identity or investigation. */
export type StaffSignalRow=Omit<OperationalGuestSignal,'metrics_json'>&{responsibleFunction?:string|null};
export type StaffSignalStandard=OperationalGuestStandard&{status?:string};

/** Same House operational projection, with existing detail/action authority checked separately. */
export function projectStaffGuestSignals(signals:readonly StaffSignalRow[],standards:readonly StaffSignalStandard[],canReadDetails=false){
  return projectOperationalGuestSignals({signals:signals.map(signal=>({...signal,metrics_json:signal.responsibleFunction==null?{}:{manual:{responsibleFunction:signal.responsibleFunction}}})),standards},canReadDetails);
}
