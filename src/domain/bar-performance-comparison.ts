import {barTotal,type BarPerformancePeriod} from './bar-performance-report';
const mean=(values:Array<number|null>)=>{const available=values.filter((v):v is number=>v!==null&&Number.isFinite(v));return{value:available.length?available.reduce((a,b)=>a+b,0)/available.length:null,covered:available.length,total:values.length}};
export function barPeriodSummary(period:BarPerformancePeriod){
 const days=period.days,nights=days.length,sales=barTotal(days,d=>d.net),checks=barTotal(days,d=>d.checks),taps=barTotal(days,d=>d.taps);
 const guestNights=barTotal(days,d=>d.guests);
 const salesPerGuest=sales===null||guestNights===null||guestNights<=0?null:sales/guestNights;
 const weather=days.flatMap(d=>d.hours.filter(h=>h.hour>=18&&h.hour<24).map(h=>h.weather?.tempC??null));
 const countries=new Map<string,{key:string;name:string;nationality:number;fallback:number;represented:number}>();
 for(const d of days)for(const c of d.countries??[]){const key=c.code||c.name,row=countries.get(key)??{key,name:c.name,nationality:0,fallback:0,represented:0};row.nationality+=c.nationality;row.fallback+=c.residenceFallback;row.represented+=c.represented;countries.set(key,row);}
 return{salesPerGuest,nights,coveredNights:days.filter(d=>d.net!==null).length,sales,salesPerNight:sales===null||!nights?null:sales/nights,checks,checksPerNight:checks===null||!nights?null:checks/nights,ticket:sales===null||checks===null||checks<=0?null:sales/checks,taps,tapsPerNight:taps===null||!nights?null:taps/nights,gameDays:days.filter(d=>d.taps!==null).length,occupancy:mean(days.map(d=>d.occupancy)),guests:mean(days.map(d=>d.guests)),arrivals:mean(days.map(d=>d.arrivals)),weather:mean(weather),countries:[...countries.values()].sort((a,b)=>b.represented-a.represented||a.name.localeCompare(b.name)),countryDays:days.filter(d=>d.countries!==null).length,rosterDays:days.filter(d=>d.roster!==null).length,eventDays:days.filter(d=>d.events!==null).length};
}
export function barPeriodsOverlap(a:BarPerformancePeriod,b:BarPerformancePeriod){return a.startDate<=b.endDate&&b.startDate<=a.endDate;}
