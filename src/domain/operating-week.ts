export type OperatingWeek={weekNumber:number;weekYear:number;monday:string;sunday:string;label:string};

const DAY_MS=86_400_000;
const isoDate=(date:Date)=>date.toISOString().slice(0,10);
const shortDate=(date:Date)=>{
  const day=String(date.getUTCDate()).padStart(2,"0");
  const month=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short"}).format(date).toUpperCase();
  return `${day} ${month}`;
};

/** ISO operating weeks run Monday through Sunday. Input is a canonical YYYY-MM-DD service date. */
export function operatingWeek(date:string):OperatingWeek{
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if(!match)throw new Error(`Invalid operating date: ${date}`);
  const current=new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3])));
  if(Number.isNaN(current.getTime()))throw new Error(`Invalid operating date: ${date}`);
  const day=current.getUTCDay()||7;
  const monday=new Date(current.getTime()-(day-1)*DAY_MS);
  const sunday=new Date(monday.getTime()+6*DAY_MS);
  const thursday=new Date(monday.getTime()+3*DAY_MS);
  const weekYear=thursday.getUTCFullYear();
  const jan4=new Date(Date.UTC(weekYear,0,4));
  const jan4Day=jan4.getUTCDay()||7;
  const firstMonday=new Date(jan4.getTime()-(jan4Day-1)*DAY_MS);
  const weekNumber=Math.floor((monday.getTime()-firstMonday.getTime())/(7*DAY_MS))+1;
  return{weekNumber,weekYear,monday:isoDate(monday),sunday:isoDate(sunday),label:`WEEK ${weekNumber} · MON ${shortDate(monday)} → SUN ${shortDate(sunday)}`};
}
