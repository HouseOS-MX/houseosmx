import type {TrainingModule,TrainingProgram,TrainingStandard} from './tools';

export const uploadLimit=4_000_000;
export const series=(program:TrainingProgram)=>program.seriesId||program.id;
export const programName=(program:TrainingProgram)=>program.title+' · v'+(program.version||1);
export const latestPublished=(all:TrainingProgram[],program:TrainingProgram)=>program.status==='PUBLISHED' &&
 !all.some(p=>series(p)===series(program)&&p.status==='PUBLISHED'&&(p.version||1)>(program.version||1));

export function trainingVideo(value:string){
 try{
  const url=new URL(value);
  if(url.protocol!=='https:'||url.password||url.username)return null;
  const host=url.hostname.replace(/^www\./,'');
  const id=host==='youtu.be'?url.pathname.slice(1):host==='youtube.com'?url.searchParams.get('v')||url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1]:null;
  if(id&&/^[\w-]{11}$/.test(id))return 'https://www.youtube-nocookie.com/embed/'+id;
  if(host==='vimeo.com'&&/^\/\d+$/.test(url.pathname))return 'https://player.vimeo.com/video'+url.pathname;
  return url.href;
 }catch{return null}
}

// The original single snapshot remains first for existing published versions.
export function linkedStandards(lesson:TrainingModule):TrainingStandard[]{
 return [...(lesson.standard?[lesson.standard]:[]),...(lesson.additionalStandards||[])];
}
export function standardReview(lesson:TrainingModule,available?:TrainingStandard[]){
 const links=linkedStandards(lesson);
 const changes=available?links.flatMap(link=>{
  const change=standardChange(link,available);
  return change?[link.title+' · '+change]:[];
 }):[];
 const gap=lesson.standardGap?.trim()||(!links.length?'No published Standard linked. Review this lesson.':'');
 return {gap,changes,review:!!gap||!!changes.length,linked:links.length>0};
}
export function standardForTraining({id,title,version,area,intent,criteria}:TrainingStandard):TrainingStandard{
 return {id,title,version,area,intent,criteria:[...criteria]};
}
export function standardChange(link:TrainingStandard,standards:TrainingStandard[]){
 const current=standards.find(s=>s.id===link.id);
 const newer=standards.filter(s=>s.area===link.area&&s.title===link.title&&s.version>link.version).sort((a,b)=>b.version-a.version)[0];
 if(newer)return 'Review matching Standard v'+newer.version;
 if(!current)return 'Linked Standard no longer published';
 return JSON.stringify(standardForTraining(current))===JSON.stringify(standardForTraining(link))?'':'Standard changed · review lesson';
}
