import {barTotal,barWeekday,type BarPerformancePeriod as Period,type BarReportDay as Day} from '@/domain/bar-performance-report';
import {barPeriodSummary} from '@/domain/bar-performance-comparison';

const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const cash=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const signed=(n:number)=>(n>0?'+':'')+fmt.format(n);
const short=(day:Day)=>new Date(day.date+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});

function activities(a:Day[],b:Day[]){
 const program=(d:Day)=>d.events?.map(e=>e.title.trim()).sort().join(' + ')||'No activity listed';
 if([...a,...b].some(d=>d.events==null))return 'The published activity list is missing for at least one night. A change cannot be confirmed.';
 if(a.length===1&&b.length===1){
  const before=program(a[0]),after=program(b[0]);
  return before===after?(a[0].events!.length?'Both nights listed '+before+'.':'Neither night listed an activity.'):
   short(a[0])+' · '+before+'. '+short(b[0])+' · '+after+'.';
 }
 if(a.length===b.length&&a.every((d,i)=>barWeekday(d.date)===barWeekday(b[i].date))){
  const changes=b.flatMap((d,i)=>program(a[i])===program(d)?[]:[short(d)+' · '+program(a[i])+' → '+program(d)]);
  return changes.length?changes.length+' of '+b.length+' matching nights had different listings. '+changes.slice(0,3).join('. ')+'.':
   'The same activities were listed on all '+b.length+' matching nights.';
 }
 const titles=(days:Day[])=>new Set(days.flatMap(d=>d.events!.map(e=>e.title.trim())));
 const left=titles(a),right=titles(b);
 const added=[...right].filter(x=>!left.has(x)),removed=[...left].filter(x=>!right.has(x));
 return (added.length?'Only in the second selection · '+added.slice(0,3).join(', ')+'. ':'')+
  (removed.length?'Only in the first · '+removed.slice(0,3).join(', ')+'.':'')||
  'The same set of activities was listed. The dates or frequency may differ.';
}

function evening(days:Day[]){
 const hours=days.flatMap(d=>d.hours.filter(h=>h.hour>=18&&h.hour<24));
 if(hours.length!==days.length*6||hours.some(h=>h.weather?.tempC==null))return null;
 const temp=hours.reduce((n,h)=>n+h.weather!.tempC!,0)/hours.length;
 const rain=hours.filter(h=>/(?:RA|DZ)/.test(h.weather?.codes??'')).length;
 const net=barTotal(hours,h=>h.net);
 return {temp,rain,hours:hours.length,sales:net===null?null:net/days.length};
}

function weather(a:Day[],b:Day[]){
 const x=evening(a),y=evening(b);
 if(!x||!y)return 'Some airport readings are missing for 18:00–midnight. There is no reliable full-evening comparison yet.';
 const delta=y.temp-x.temp;
 const change=Math.abs(delta)<0.1?'nearly unchanged':fmt.format(Math.abs(delta))+'°C '+(delta>0?'warmer':'cooler');
 const rain=x.rain||y.rain?' Rain or drizzle was reported in '+x.rain+'/'+x.hours+' → '+y.rain+'/'+y.hours+' hours.':'';
 const sales=x.sales!==null&&y.sales!==null?' Bar sales during those hours averaged MX$'+cash.format(x.sales)+' → MX$'+cash.format(y.sales)+' per night.':'';
 return 'From 18:00 to midnight the airport was '+change+' ('+fmt.format(x.temp)+' → '+fmt.format(y.temp)+'°C).'+rain+sales+
  ' Airport readings cannot tell us whether weather affected terrace sales.';
}

type Summary=ReturnType<typeof barPeriodSummary>;
function guestMix(a:Summary,b:Summary,first:Period,second:Period){
 const total=(p:Summary)=>p.countries.reduce((sum,c)=>sum+c.represented,0);
 const left=total(a),right=total(b);
 if(!left||!right||a.countryDays!==a.nights||b.countryDays!==b.nights)
  return 'Guest countries are missing for at least one night. The change in guest mix is unknown.';
 const shares=(s:Summary,n:number)=>new Map(s.countries.map(c=>[c.key,100*c.represented/n]));
 const x=shares(a,left),y=shares(b,right);
 const names=new Map([...a.countries,...b.countries].map(c=>[c.key,c.name]));
 const moves=[...names].map(([key,name])=>{
  const before=x.get(key)??0,after=y.get(key)??0;
  return {name,before,after,delta:after-before};
 }).sort((l,r)=>Math.abs(r.delta)-Math.abs(l.delta));
 const gap=moves.reduce((sum,m)=>sum+Math.abs(m.delta),0)/2;
 const unknown=[first,second].map(p=>barTotal(p.days,d=>d.unknownCountry));
 const basis=[...a.countries,...b.countries].some(c=>c.fallback>0)?'Residence fills missing nationalities.':'Based on recorded nationalities.';
 const sample=left+' → '+right+' known '+(a.nights+b.nights>2?'guest-nights':'guests')+'. '+basis+
  (unknown.some(n=>n!==0)?' Unknown country counts · '+unknown.map(n=>n??'unavailable').join(' → ')+'.':'');
 const biggest=moves.filter(m=>Math.abs(m.delta)>=0.05).slice(0,2).map(m=>
  m.name+' '+fmt.format(m.before)+'% → '+fmt.format(m.after)+'% ('+signed(m.delta)+' pp)').join('. ');
 return <>{Math.min(left,right)<20&&<b>Small sample. </b>}{gap<0.05?'The recorded country shares were unchanged.':
  <>Country mix shifted by <b>{fmt.format(gap)} percentage points</b> overall. {biggest&&biggest+'.'}</>}
  <p className="bar-analysis-note">{sample} The overall change adds up the increases in country shares. House guest counts cannot identify buyers.</p></>;
}

export function BarOperatingStory({first,second}:{first:Period;second:Period}){
 const a=barPeriodSummary(first),b=barPeriodSummary(second);
 const x=a.occupancy.value,y=b.occupancy.value;
 return <div className="bar-stories bar-operating-story">
  <div><h4>Published activities</h4>{activities(first.days,second.days)}</div>
  <div><h4>House occupancy</h4>
   {x==null||y==null||a.occupancy.covered!==a.nights||b.occupancy.covered!==b.nights?
    'Missing house snapshots prevent a full occupancy comparison.':
    <>{a.nights+b.nights>2?'Average occupancy':'Occupancy'} {Math.abs(y-x)<.05?'held near '+fmt.format(x)+'%':
     'went from '+fmt.format(x)+'% to '+fmt.format(y)+'% ('+signed(y-x)+' percentage points)'}. These are house snapshots. Bar sales may also include visitors.</>}
  </div>
  <div><h4>Weather and evening sales</h4>{weather(first.days,second.days)}</div>
  <div><h4>Guest country mix</h4>{guestMix(a,b,first,second)}</div>
 </div>;
}
