import type {AccommodationPerformance} from "@/domain/accommodation-performance";

const money=(value:number|null|undefined,currency:string)=>value==null?"NOT AVAILABLE":new Intl.NumberFormat("es-MX",{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
const count=(value:number|null|undefined)=>value==null?"NOT AVAILABLE":String(value);
const percent=(value:number|null|undefined)=>value==null?"NOT AVAILABLE":`${value.toFixed(1)}%`;
export function accommodationStatus(model:AccommodationPerformance){
 const state=model.serviceState==="OPEN"?"PROVISIONAL":model.serviceState==="MIXED"?"MIXED PERIOD · PROVISIONAL":model.serviceState==="BOOKED"?"BOOKED":"COMPLETED SERVICE DATE";
 const freshness=model.freshness==="LAST_CONFIRMED"?"LAST CONFIRMED · ":model.freshness==="UNAVAILABLE"?"SOURCE UNAVAILABLE · ":"";
 return `${freshness}${state} · ${model.coverage.revenueComplete?"category revenue reconciled":"CATEGORY REVENUE INCOMPLETE"}`;
}
export function accommodationOverviewMetrics(model:AccommodationPerformance|null|undefined,date:string,currency:string,refreshFailed=false){
 const value=model?.startDate===date&&model.endDate===date?model:null,status=value?accommodationStatus(refreshFailed?{...value,freshness:"LAST_CONFIRMED"}:value):"Category evidence unavailable";
 return[
  {label:"Dorm occupancy",value:percent(value?.dorm.occupancyPct),meta:`Sold sellable bed-nights ÷ available bed-nights · ${status}`},
  {label:"Dorm ABR",value:money(value?.dorm.abr,currency),meta:`Average Bed Rate · dorm revenue ÷ bed-nights sold · ${status}`},
  {label:"Private occupancy",value:percent(value?.private.occupancyPct),meta:`Sold private room-nights ÷ available room-nights · ${status}`},
  {label:"Private ADR",value:money(value?.private.adr,currency),meta:`Average Daily Rate · private revenue ÷ room-nights sold · ${status}`},
 ];
}
export function accommodationSummaryEntries(model:AccommodationPerformance|undefined,currency:string):Array<[string,string]>{
 return[
  ["Accommodation completeness",model?.completeness??"UNAVAILABLE"],
  ["Accommodation source status",model?accommodationStatus(model):"UNAVAILABLE"],
  ["Accommodation as of",model?.asOf??"NOT AVAILABLE"],
  ["Dorm accommodation revenue",money(model?.dorm.revenue,currency)],
  ["Dorm bed-nights sold",count(model?.dorm.soldBedNights)],
  ["Dorm bed-nights available",count(model?.dorm.availableBedNights)],
  ["Dorm occupancy",percent(model?.dorm.occupancyPct)],
  ["Dorm ABR",money(model?.dorm.abr,currency)],
  ["Private accommodation revenue",money(model?.private.revenue,currency)],
  ["Private room-nights sold",count(model?.private.soldRoomNights)],
  ["Private room-nights available",count(model?.private.availableRoomNights)],
  ["Private occupancy",percent(model?.private.occupancyPct)],
  ["Private ADR",money(model?.private.adr,currency)],
  ["Cloudbeds room revenue",money(model?.reconciliation.cloudbedsRoomRevenue,currency)],
  ["Classified posted revenue",money(model?.reconciliation.classifiedRevenue,currency)],
  ["Unmapped posted revenue",money(model?.reconciliation.unmappedRevenue,currency)],
  ["Unexplained report / posted difference",money(model?.reconciliation.delta,currency)],
  ["Unclassified Cloudbeds difference",money(model?.reconciliation.unclassifiedDifference,currency)],
 ];
}

export function AccommodationPeriodDetails({model,currency}:{model:AccommodationPerformance|undefined;currency:string}){
 if(!model)return <div className="report-section"><h4>Accommodation economics</h4><p className="policy">CATEGORY REVENUE INCOMPLETE · No exact category evidence is available for this period.</p></div>;
 const rows:Array<[string,string,string]>=[
  ["Accommodation revenue",money(model.dorm.revenue,currency),money(model.private.revenue,currency)],
  ["Sold nights",count(model.dorm.soldBedNights),count(model.private.soldRoomNights)],
  ["Available nights",count(model.dorm.availableBedNights),count(model.private.availableRoomNights)],
  ["Occupancy",percent(model.dorm.occupancyPct),percent(model.private.occupancyPct)],
  ["Average rate",money(model.dorm.abr,currency),money(model.private.adr,currency)],
 ];
 return <div className="report-section">
  <h4>Accommodation economics · {model.completeness}</h4>
  <p className="policy">{accommodationStatus(model)} · As of {model.asOf??"unavailable"}. Completed service dates can still receive source adjustments.</p>
  <div style={{overflowX:"auto"}}><table className="table"><thead><tr><th>Metric</th><th>Dorm · bed-nights / ABR</th><th>Private · room-nights / ADR</th></tr></thead><tbody>{rows.map(([label,dorm,privateValue])=><tr key={label}><td>{label}</td><td>{dorm}</td><td>{privateValue}</td></tr>)}</tbody></table></div>
  <p className="policy">Dorm ABR = dorm accommodation revenue ÷ dorm bed-nights sold. Private ADR = private accommodation revenue ÷ private room-nights sold. Period rates divide summed revenue by summed sold nights.</p>
  <p className="policy">{model.sourceBasis}. Revenue shown during incomplete coverage is the classified portion only; a missing rate is never zero.</p>
  <details><summary>Inspect Cloudbeds reconciliation</summary><table className="table"><tbody>{accommodationSummaryEntries(model,currency).slice(13).map(([label,value])=><tr key={label}><td>{label}</td><td>{value}</td></tr>)}</tbody></table>
   <p className="policy">Dorm + Private + unmapped posted revenue = observed posted room revenue. The separate report / posted difference must also reconcile within {money(model.reconciliation.tolerance,currency)} before category rates become complete. Differences are never allocated to a category.</p>
   <p className="policy">Affected source population: {model.coverage.unmappedTransactions} unmapped transactions; {model.coverage.unmappedSoldNights} unmapped or ambiguous sold nights. Cloudbeds total as of {model.reconciliation.referenceAsOf??"unavailable"}.</p>
   {model.issues.slice(0,50).map((issue,index)=><p className="policy" key={`${issue.code}-${index}`}>{issue.code}: {issue.message}{issue.population.length?` · ${issue.population.slice(0,5).join(", ")}`:""}</p>)}
  </details>
 </div>;
}
