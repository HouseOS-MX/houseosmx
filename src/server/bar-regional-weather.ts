import {shiftServiceDate} from '@/domain/reporting-period';
import {barRound,type BarReportHour} from '@/domain/bar-performance-report';

type Weather=NonNullable<BarReportHour['weather']>;
export type WeatherHours=Record<string,Weather>;
const numeric=(s:string)=>/^-?\d+(?:\.\d+)?$/.test(s)?Number(s):null;
export function parseAirportWeather(csv:string,start:string,end:string):WeatherHours{
 const lines=csv.trim().split(/\r?\n/);
 if(lines.shift()!=='station,valid,tmpc,sknt,wxcodes')throw Error('Unexpected weather archive format');
 const from=Date.parse(start+'T07:00:00-06:00'),to=Date.parse(shiftServiceDate(end,1)+'T07:00:00-06:00');
 const groups=new Map<string,Map<string,{temp:number|null;wind:number|null;codes:string}>>();
 for(const line of lines){
  const [station,valid,temp,wind,codes]=line.split(',');
  if(station!=='MMMX'||!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(valid))continue;
  const stamp=Date.parse(valid.replace(' ','T')+':00Z');
  if(!Number.isFinite(stamp)||stamp<from||stamp>=to||stamp>Date.now())continue;
  const key=new Date(stamp-6*3600000).toISOString().slice(0,13);
  const group=groups.get(key)??new Map();
  group.set(valid,{temp:numeric(temp),wind:numeric(wind),codes:codes==='M'?'':codes});
  groups.set(key,group);
 }
 const result:WeatherHours={};
 const mean=(values:(number|null)[],scale=1)=>{
  const present=values.filter((v):v is number=>v!==null&&Number.isFinite(v));
  return present.length?barRound(scale*present.reduce((a,b)=>a+b,0)/present.length):null;
 };
 for(const [key,group] of groups){
  const records=[...group.values()],times=[...group.keys()].sort().map(t=>t.replace(' ','T')+':00Z');
  result[key]={reports:records.length,tempC:mean(records.map(r=>r.temp)),windKmh:mean(records.map(r=>r.wind),1.852),
   codes:[...new Set(records.map(r=>r.codes).filter(Boolean))].join(' ')||null,first:times[0],last:times.at(-1)!};
 }
 return result;
}
export async function readAirportWeather(start:string,end:string){
 // IEM uses an exclusive UTC end date. Include the following morning in CDMX.
 const [year1,month1,day1]=start.split('-'),[year2,month2,day2]=shiftServiceDate(end,2).split('-');
 const query=new URLSearchParams({station:'MMMX'});
 for(const field of ['tmpc','sknt','wxcodes'])query.append('data',field);
 for(const [key,value] of Object.entries({year1,month1,day1,year2,month2,day2,tz:'Etc/UTC',format:'onlycomma',latlon:'no',elev:'no',missing:'M',trace:'T',direct:'no'}))query.append(key,value);
 query.append('report_type','3');query.append('report_type','4');
 const response=await fetch('https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?'+query,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('Weather archive unavailable');
 return parseAirportWeather(await response.text(),start,end);
}
