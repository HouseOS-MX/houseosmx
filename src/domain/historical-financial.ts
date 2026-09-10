/** Imported reference facts never constitute live PMS, POS or Money authority. */
export type HistoricalMetric='receptionCard'|'receptionCash'|'receptionBankCard'|'receptionNetCard'|'barCard'|'barNetCard'|'barCash'|'receptionCollections'|'barReceipts';
export const historicalMetricLabels:Record<HistoricalMetric,string>={receptionCard:'Reception Mercado Pago collections',receptionCash:'Reception cash collections',receptionBankCard:'Reception Ban Bajio collections',receptionNetCard:'Reception reported net Mercado Pago',barCard:'Bar reported iZettle gross',barNetCard:'Bar reported iZettle net',barCash:'Bar reported cash',receptionCollections:'Reception collections: listed card + cash',barReceipts:'Bar receipts: listed iZettle + cash'};
export type SourceCell={cell:string;raw:string};
export type HistoricalValue={cents:number|null;status:'RECORDED'|'DERIVED'|'UNKNOWN'|'CONFLICT';evidence:SourceCell[];reason?:string};
export type HistoricalDay={date:string;metrics:Partial<Record<HistoricalMetric,HistoricalValue>>};
export type HistoricalExpense={id:string;family:string;date:string|null;rawDate:string;description:string;amount:HistoricalValue};
export type HistoricalWarning={code:string;detail:string;cells:string[]};
export type HistoricalImport={importAuthorization?:{approvalId:string;actorId:string;sourceHash:string;capability:string;authorizedAt:string};id:string;sourceHash:string;filename:string;rawBase64:string;importedAt:string;actor:{id:string;name:string};propertyId:string;year:number;currency:'MXN';metadataBasis:string;normalizationVersion:'apapacho-csv-v1';days:HistoricalDay[];expenses:HistoricalExpense[];warnings:HistoricalWarning[]};
export type HistoricalStore={version:1;imports:HistoricalImport[]};
export const strictCalendarDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
const shift=(date:string,days:number)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
export function historicalPeriod(asOf:string,period:string,from?:string,to?:string){
 if(!strictCalendarDate(asOf))throw new Error('Choose a valid comparison date.');
 let start=asOf,end=asOf;
 if(period==='WEEK')start=shift(asOf,-(new Date(asOf+'T12:00:00Z').getUTCDay()+6)%7);
 else if(period==='MONTH')start=asOf.slice(0,7)+'-01';
 else if(period==='CUSTOM'){if(!strictCalendarDate(from??'')||!strictCalendarDate(to??''))throw new Error('Choose valid custom dates.');start=from!;end=to!;}
 else if(period!=='TODAY')throw new Error('Unknown period.');
 const length=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;if(length<1||length>366)throw new Error('Choose an ordered period of at most 366 days.');
 return {from:start,to:end,dates:Array.from({length},(_,i)=>shift(start,i))};
}
export function historicalBenchmark(source:HistoricalImport|undefined,asOf:string,period:string,method:string,metric:HistoricalMetric,from?:string,to?:string){
 if(!(metric in historicalMetricLabels))throw new Error('Unknown historical metric.');
 if(!['PRIOR_YEAR','WEEKDAY'].includes(method))throw new Error('Unknown comparison method.');
 const current=historicalPeriod(asOf,period,from,to);
 const dates=current.dates.map(d=>method==='WEEKDAY'?shift(d,-364):`${Number(d.slice(0,4))-1}${d.slice(4)}`);
 const firstDate=source?.days[0]?.date,lastDate=source?.days.at(-1)?.date;
 const evaluated=dates.map(date=>{if(!strictCalendarDate(date)||!source||!firstDate||!lastDate||date<firstDate||date>lastDate)return{kind:'OUTSIDE_SOURCE_COVERAGE' as const,value:undefined};const value=source.days.find(x=>x.date===date)?.metrics[metric];if(value?.status==='CONFLICT')return{kind:'CONFLICTED' as const,value};if(!value||value.cents===null)return{kind:'MISSING' as const,value};return{kind:'KNOWN' as const,value}});
 const values=evaluated.map(row=>row.value);
 const known=values.filter((v):v is HistoricalValue=>v?.cents!==null&&v?.cents!==undefined);
 const complete=known.length===dates.length;
 const outsideCoverageDays=evaluated.filter(row=>row.kind==='OUTSIDE_SOURCE_COVERAGE').length,conflictedDays=evaluated.filter(row=>row.kind==='CONFLICTED').length,missingDays=evaluated.filter(row=>row.kind==='MISSING').length;
 return {current:{from:current.from,to:current.to},reference:{from:dates[0],to:dates.at(-1)!,knownDays:known.length,requestedDays:dates.length,outsideCoverageDays,conflictedDays,missingDays,status:complete?'COMPLETE':'UNAVAILABLE',amount:complete?known.reduce((n,v)=>n+v.cents!,0)/100:null},metric,label:historicalMetricLabels[metric],method,timezone:'America/Mexico_City',dateBasis:'CALENDAR_DAY',actual:null,variance:null,variancePct:null,comparisonStatus:'UNAVAILABLE',reason:'No comparable authoritative current collection series is established. Cloudbeds room revenue, Parrot transaction totals and Money requests are not substituted.',source:source?{id:source.id,hash:source.sourceHash,filename:source.filename,importedAt:source.importedAt,year:source.year,currency:source.currency,metadataBasis:source.metadataBasis,normalizationVersion:source.normalizationVersion,firstDate:source.days[0]?.date,lastDate:source.days.at(-1)?.date}:null};
}
/** Future adapters must establish matching basis and complete source coverage first. */
export function comparableVariance(actual:{amount:number|null;basis:string;complete:boolean},reference:{amount:number|null;basis:string;complete:boolean}){
 if(!actual.complete||!reference.complete||actual.amount===null||reference.amount===null||actual.basis!==reference.basis)return {variance:null,variancePct:null};
 const delta=Math.round((actual.amount-reference.amount)*100)/100;
 return {variance:delta,variancePct:reference.amount===0?null:delta/reference.amount*100};
}
