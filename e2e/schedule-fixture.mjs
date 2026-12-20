import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
import {createRequire} from 'node:module';
const {operatingResponsibilities}=createRequire(import.meta.url)('../src/config/operations/schedule-responsibilities.ts');
export const addDays=(date,days)=>new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);

/** Current, fully covered synthetic week; never open an operator database. */
export function scheduleFixture(prefix,offsetWeeks=2,crossDepartment=false){
 const file=process.env.HOUSEOS_DB_PATH;
 if(process.env.VERCEL||process.env.VERCEL_ENV||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||!file||file!==process.env.HOUSEOS_E2E_SEEDED_DB||!basename(dirname(file)).startsWith('houseos-e2e-'))throw Error('Dedicated initialized synthetic database required');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),weekday=new Date(today+'T12:00:00Z').getUTCDay();
 const week=addDays(today,-(weekday===0?6:weekday-1)+offsetWeeks*7),people=operatingResponsibilities.map((slot,index)=>({id:prefix+'-P'+index,name:prefix+' person '+index,primaryFunction:'Front Desk',functions:['Front Desk','Bar'],phone:'',active:true}));
 const assignments=Array.from({length:7},(_,day)=>operatingResponsibilities.map((slot,index)=>({id:prefix+'-'+day+'-'+index,date:addDays(week,day),function:slot.department,position:slot.name,personId:people[index].id,person:people[index].name,start:slot.start,end:slot.end,location:'Apapacho',status:'DRAFT'}))).flat();
 const missing=assignments.shift();
 if(crossDepartment)Object.assign(people[0],{primaryFunction:'Night',functions:['Night']});
 const db=new DatabaseSync(file);
 try{
  const row=db.prepare('SELECT * FROM shared_documents WHERE scope=?').get('tools');if(!row)throw Error('Canonical Tools fixture missing');
  const state=JSON.parse(row.state_json),beforeOtherWeeks=state.scheduleAssignments.filter(item=>item.date<week||item.date>addDays(week,6));
  const next={...state,people:[...state.people.filter(item=>!item.id.startsWith(prefix+'-')), ...people],scheduleAssignments:[...beforeOtherWeeks,...assignments],schedulePublications:{...state.schedulePublications,[week]:{weekStart:week,status:'DRAFT'}}};
  const saved=db.prepare('UPDATE shared_documents SET state_json=?,revision=revision+1,updated_at=?,updated_by=? WHERE scope=? AND revision=?').run(JSON.stringify(next),new Date().toISOString(),'Synthetic browser fixture','tools',row.revision);
  if(saved.changes!==1)throw Error('Synthetic fixture changed concurrently');
  return {week,missing,people,beforeOtherWeeks};
 }finally{db.close();}
}

export async function completeSchedule(page,fixture){
 await page.goto('/tools/schedule');
 await page.getByRole('heading',{name:'House schedule',exact:true}).waitFor();
 for(let week=0;week<2;week++)await page.getByRole('button',{name:'Next →',exact:true}).click();
 const {missing}=fixture;
 await page.getByRole('button',{name:`Assign ${missing.position} ${missing.date}`,exact:true}).click();
 await page.getByRole('combobox',{name:`${missing.position} ${missing.date} person`,exact:true}).selectOption(missing.personId);
 await page.getByRole('button',{name:`Change ${missing.person} ${missing.position} ${missing.date}`,exact:true}).waitFor();
}
