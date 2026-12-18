import React from "react";
import {netPrivateRevpar,accommodationPerformanceValues,type AccommodationCategory,type AccommodationPerformance} from "@/domain/accommodation-performance";

export const accommodationMoney=(value:number|null|undefined,currency:string)=>value==null?"NOT AVAILABLE":new Intl.NumberFormat("es-MX",{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
const money=accommodationMoney;
const count=(value:number|null|undefined)=>value==null?"NOT AVAILABLE":String(value);
const percent=(value:number|null|undefined)=>value==null?"NOT AVAILABLE":`${value.toFixed(2)}%`;
export function accommodationStatus(model:AccommodationPerformance){
 const state=model.serviceState==="OPEN"?"PROVISIONAL":model.serviceState==="MIXED"?"MIXED PERIOD · PROVISIONAL":model.serviceState==="BOOKED"?"FORWARD CATEGORY UNAVAILABLE":"COMPLETED SERVICE DATE";
 const freshness=model.freshness==="LAST_CONFIRMED"?"LAST CONFIRMED · ":model.freshness==="UNAVAILABLE"?"SOURCE UNAVAILABLE · ":"";
 return `${freshness}${state} · ${model.completeness}`;
}
export function accommodationOverviewMetrics(model:AccommodationPerformance|null|undefined,date:string,currency:string,refreshFailed=false){
 const value=model?.schemaVersion===2&&model.startDate===date&&model.endDate===date?model:null,status=value?accommodationStatus(refreshFailed?{...value,freshness:"LAST_CONFIRMED"}:value):"Category report unavailable";
 const meta=`Cloudbeds filtered report · ${status} · source as of ${value?.asOf??"unconfirmed"}`;
 const values=accommodationPerformanceValues(value);
 const availableRevenue=(category:AccommodationCategory,amount:number|null)=>money(value?.reportId===110&&value.currency===currency&&value.freshness!=="UNAVAILABLE"&&value.asOf&&Number.isFinite(Date.parse(value.asOf))&&(value.serviceState==="OPEN"||value.serviceState==="CLOSED")&&!value.issues.some(issue=>issue.category===category&&issue.code==="FILTERED_RATE_MISMATCH")?amount:null,currency);
 return[
  {label:"Dorm occupancy",value:percent(value?.dorm.occupancyPct),meta},
  {label:"Dorm ABR",value:money(value?.dorm.abr,currency),meta:`Average Bed Rate · ${meta}`},
  {label:"Dorm RevPAB",value:availableRevenue("DORM",values.dormRevPab),meta:`Dorm revenue / available dorm beds · ${meta}`},
  {label:"Private occupancy",value:percent(value?.private.occupancyPct),meta},
  {label:"Private ADR",value:money(value?.private.adr,currency),meta:(value?.private.stay?value.private.stay.sold?"Nightly charges before adjustments / sold rooms":"No private rooms sold":"Awaiting verified nightly charges and sold rooms")+" · "+meta},
  {label:"Private RevPAR",value:availableRevenue("PRIVATE",values.privateRevpar),meta:`Private revenue / available private rooms · Before adjustments · ${meta}`},
 ];
}
export function accommodationSummaryEntries(model:AccommodationPerformance|undefined,currency:string):Array<[string,string]>{
 return[
  ["Accommodation completeness",model?.completeness??"UNAVAILABLE"],
  ["Accommodation source status",model?accommodationStatus(model):"UNAVAILABLE"],
  ["Cloudbeds source as of",model?.asOf??"UNCONFIRMED"],
  ["Report retrieved at",model?.retrievedAt??"NOT AVAILABLE"],
  ["Dorm revenue",money(model?.dorm.revenue,currency)],
  ["Dorm sold accommodations",count(model?.dorm.soldAccommodations)],
  ["Dorm occupancy",percent(model?.dorm.occupancyPct)],
  ["Dorm ABR",money(model?.dorm.abr,currency)],
  ["Private revenue",money(model?.private.revenue,currency)],
  ["Private rooms sold",count(model?.private.roomsSold)],
  ["Private occupancy",percent(model?.private.occupancyPct)],
  ["Private nightly charges before adjustments",money(model?.private.stay?model.private.stay.cents/100:null,currency)],
  ["Private ADR",money(model?.private.adr,currency)],
  ["Private RevPAR before adjustments",money(accommodationPerformanceValues(model).privateRevpar,currency)],
  ["Net private RevPAR after adjustments",money(netPrivateRevpar(model),currency)],
 ];
}
export function AccommodationPeriodDetails({model,currency}:{model:AccommodationPerformance|undefined;currency:string}){
 if(!model)return <div className="report-section"><h4>Accommodation performance</h4><p className="policy">Cloudbeds category reporting is unavailable for this period.</p></div>;
 const rows:Array<[string,string,string]>=[
  ["Net revenue",money(model.dorm.revenue,currency),money(model.private.revenue,currency)],
  ["Nightly charges before adjustments","—",money(model.private.stay?model.private.stay.cents/100:null,currency)],
  ["Sold accommodations / rooms",count(model.dorm.soldAccommodations),count(model.private.roomsSold)],
  ["Occupancy",percent(model.dorm.occupancyPct),percent(model.private.occupancyPct)],
  ["Dorm ABR / Private ADR",money(model.dorm.abr,currency),money(model.private.adr,currency)],
  ["Private RevPAR before adjustments","—",money(accommodationPerformanceValues(model).privateRevpar,currency)],
  ["Net private RevPAR after adjustments","—",money(netPrivateRevpar(model),currency)],
 ];
 return <div className="report-section">
  <h4>Accommodation performance · {model.completeness}</h4>
  <p className="policy">{accommodationStatus(model)} · Cloudbeds source as of {model.asOf??"unconfirmed"}. Retrieved {model.retrievedAt??"unavailable"}. Completed dates can still receive Cloudbeds adjustments.</p>
  <div style={{overflowX:"auto"}}><table className="table"><thead><tr><th>Metric</th><th>Dorm</th><th>Private</th></tr></thead><tbody>{rows.map(([label,dorm,privateValue])=><tr key={label}><td>{label}</td><td>{dorm}</td><td>{privateValue}</td></tr>)}</tbody></table></div>
  <p className="policy">Private ADR divides nightly charges before tax and adjustments by sold private room-nights. Private RevPAR divides the same charges by available room-nights. Net private RevPAR includes adjustments. Dorm ABR uses the Cloudbeds filtered rate.</p>
  {!model.private.stay&&<p className="policy">Private ADR and Private RevPAR are unavailable until charges and sold rooms are verified for every date.</p>}
  <p className="policy">Occupancy uses Cloudbeds Occupancy. {model.sourceBasis}.</p>
  {model.issues.map((issue,index)=><p className="policy" key={`${issue.code}-${index}`}>{issue.category?`${issue.category}: `:""}{issue.message}</p>)}
 </div>;
}
