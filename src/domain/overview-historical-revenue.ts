import type {CollectionTotals,MoneyFieldView} from './overview-money';
export type HistoricalRevenueField={
 value:number|null;
 snapshotAt:string|null;
 state:'CONFIRMED'|'RETAINED'|'UNAVAILABLE'|'UNQUALIFIED';
 source:'DAILY_FINANCIAL_REPORT'|'DAILY_FINANCIAL_FACT'|'MANAGEMENT'|null;
 partial:boolean;
 reason:string;
};
export type OverviewSavedManagement={
 historicalCollections?:MoneyFieldView<CollectionTotals>;
 ok:true;currency:string;
 yesterday:{date:string;status:string;occupancyPct:number|null;adr:number|null;revpar:number|null;roomRevenue:number|null;totalRevenue:number|null;collected:number|null;refunds:number|null};
 historicalRevenue:{roomRevenue:HistoricalRevenueField;totalRevenue:HistoricalRevenueField};
 sync:{syncedAt:string|null;freshness:'LIVE'|'STALE';staleReason?:string};
};

export function classifyOverviewSavedManagement(value:OverviewSavedManagement,at:string):OverviewSourceAttempt<OverviewSavedManagement>{
 if(value.sync.freshness==='LIVE'&&value.sync.syncedAt)return{outcome:'SUCCESS',at,value,confirmedAt:value.sync.syncedAt};
 // Apply the incoming historical-only projection even after a previously live
 // management read. Otherwise the generic retained-value rule would resurrect
 // the prior, now-expired Accounting fields instead of these explicit nulls.
 const original=value.sync.syncedAt??value.historicalCollections?.confirmedAt??value.historicalRevenue.totalRevenue.snapshotAt??value.historicalRevenue.roomRevenue.snapshotAt??undefined;
 return{outcome:'PARTIAL',at,value,confirmedAt:original,error:value.sync.staleReason||'Saved management confirmation is retained; historical revenue has independent provenance.'};
}

export function managementFieldsAvailable(value:OverviewSavedManagement,now=Date.now()){
 const at=Date.parse(value.sync.syncedAt??'');
 return Number.isFinite(at)&&at<=now&&now-at<=30*60_000;
}

export function validateOverviewSavedManagement(value:unknown,date:string):OverviewSavedManagement{
 const row=value as OverviewSavedManagement|null;
 // Check the clock again when the request completes: a pre-midnight response
 // must not populate a new service day's Yesterday card.
 const current=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const yesterday=new Date(Date.parse(date+'T00:00:00Z')-86_400_000).toISOString().slice(0,10);
 if(!row||row.ok!==true||date!==current||row.yesterday?.date!==yesterday||!row.historicalRevenue)throw new Error('Saved management source has a different operating date.');
 return row;
}

export function historicalRevenueLabel(date:string,field:HistoricalRevenueField){
 const basis=`Cloudbeds Daily Financial · total revenue · ${date}`;
 if(field.value===null)return `${basis} · Unavailable · ${field.reason}`;
 if(!field.snapshotAt)return `${basis} · Saved value · original field confirmation unavailable`;
 const time=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(field.snapshotAt));
 return `${basis} · ${field.state==='RETAINED'?'LAST CONFIRMED':'Confirmed report'} · snapshot ${time}${field.partial?' · partial financial coverage':''} · finalization not established`;
}
import type {OverviewSourceAttempt} from './overview-source-result';
