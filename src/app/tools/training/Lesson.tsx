import type {TrainingModule,TrainingStandard} from '@/domain/tools';
import {trainingVideo,linkedStandards} from '@/domain/training-library';

export function StandardContent({link}:{link:TrainingStandard}){
 return <details className="lesson-standard"><summary>{link.title} · Standard v{link.version}</summary>
  <p>{link.intent}</p><ul>{link.criteria.map((line,i)=><li key={i}>{line}</li>)}</ul>
 </details>;
}
export function Lesson({lesson:m,program}:{lesson:TrainingModule;program:string}){
 const video=m.video&&trainingVideo(m.video);
 return <div className="lesson-body">
  <b>{m.title}</b><p>{m.outcome}</p>
  {!!m.content.length&&<ul>{m.content.map((line,i)=><li key={i}>{line}</li>)}</ul>}
  {linkedStandards(m).map(link=><StandardContent key={link.id} link={link}/> )}
  {m.materials?.map(file=><a key={file.id} className="lesson-file" href={'/api/training?'+new URLSearchParams({program,module:m.id,file:file.id})}>↓ {file.name} · {Math.ceil(file.size/1000)} KB</a>)}
  {video&&(/^https:\/\/(www\.youtube-nocookie\.com\/embed\/[\w-]{11}|player\.vimeo\.com\/video\/\d+)$/.test(video)?
   <details><summary>Watch video</summary><iframe title={m.title+' video'} loading="lazy" src={video} allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/></details>:
   <a className="lesson-file" href={video} target="_blank" rel="noopener noreferrer">Open video ↗</a>)}
  {m.question&&<div className="lesson-practice"><small>Practice question</small><p>{m.question}</p><details><summary>Check your answer</summary><p>{m.answer}</p></details></div>}
  {m.evidence&&<p><strong>Demonstrate</strong> · {m.evidence}</p>}
  {m.assessment&&<p><strong>Assessment</strong> · {m.assessment}</p>}
  {m.source&&<small>Source · {m.source}</small>}
 </div>
}
