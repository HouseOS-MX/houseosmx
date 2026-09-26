export type GovernedStandard={id:string;standard_key:string};
export type GovernedStandardAudit={id:string;occurred_at:string;entity_id:string;payload_json:Record<string,unknown>};

export function governedStandardsWithLatestAudit<T extends GovernedStandard,A extends GovernedStandardAudit>(standards:T[],audits:A[]){
 const latestByKey=new Map<string,A>();
 for(const audit of audits)if(!latestByKey.has(audit.entity_id))latestByKey.set(audit.entity_id,audit);
 const seen=new Set<string>();
 return standards.flatMap(standard=>{
  if(seen.has(standard.standard_key))return[];
  const latestAudit=latestByKey.get(standard.standard_key);
  if(!latestAudit)return[];
  seen.add(standard.standard_key);
  return[{standard,latestAudit}];
 });
}
