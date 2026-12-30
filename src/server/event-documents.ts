import {createHash} from 'node:crypto';
import {briefingTeam,type Team} from '@/domain/event-board';
import {fileLimit,type BriefFile} from '@/domain/event-documents';
import type {SharedDocument} from './house-store';

export const propertyId='8335835769864192';
export const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
export const directory=(eventId?:string)=>'brief-files-'+propertyId+'-'+(eventId?digest(eventId):'library');
export const contentKey=(id:string)=>'brief-file-'+propertyId+'-'+id;
export type Entry=BriefFile&{digest:string};
export class FileProblem extends Error{
 constructor(message:string,readonly status:number){super(message)}
}

export function validName(name:string){
 return name.length<=120&&/^[\p{L}\p{N}][\p{L}\p{N}\p{M} ()_&.,'-]*\.(pdf|docx)$/iu.test(name)&&!name.includes('..');
}

/** Documents are served only as attachments, never rendered by House OS.
 * Check extension against container signatures. This is not a malware scan. */
export function validateDocument(name:string,data:Buffer){
 if(!validName(name))throw new FileProblem('Use a short PDF or DOCX filename without special characters.',400);
 if(!data.length||data.length>fileLimit)throw new FileProblem('Choose a nonempty file up to 2 MB.',413);
 if(/\.pdf$/i.test(name)){
  if(data.subarray(0,5).toString('latin1')!=='%PDF-'||!data.subarray(-1024).includes('%%EOF'))
   throw new FileProblem('The file does not look like a PDF.',400);
 }else if(data.length<4||data.readUInt32LE(0)!==0x04034b50||!data.includes('[Content_Types].xml')||!data.includes('word/document.xml')||
   !data.subarray(-65557).includes(Buffer.from([0x50,0x4b,5,6]))||/vbaProject\.bin|word\/embeddings\//i.test(data.toString('latin1'))){
  throw new FileProblem('Choose a DOCX without macros or embedded files.',400);
 }
}

export async function receiveDocument(request:Request,name:string){
 const size=Number(request.headers.get('content-length'));
 if(size>fileLimit)throw new FileProblem('Choose a file up to 2 MB.',413);
 const reader=request.body?.getReader();
 if(!reader)throw new FileProblem('Choose a file.',400);
 let length=0;
 const chunks:Uint8Array[]=[];
 for(;;){
  const {done,value}=await reader.read();
  if(done)break;
  length+=value.byteLength;
  if(length>fileLimit){await reader.cancel();throw new FileProblem('Choose a file up to 2 MB.',413)}
  chunks.push(value);
 }
 const bytes=Buffer.concat(chunks);
 validateDocument(name,bytes);
 return bytes;
}

export function readIndex(doc:SharedDocument|undefined,eventId?:string){
 if(!doc)return {rows:[] as Entry[],revision:0};
 const index=doc.state as {eventId:string|null;rows:Entry[]};
 if(doc.scope!==directory(eventId)||!Number.isSafeInteger(doc.revision)||doc.revision<1||
    index?.eventId!==(eventId??null)||!Array.isArray(index.rows)||index.rows.some(f=>
     !/^[0-9a-f-]{36}$/.test(f.id)||!validName(f.name)||!f.by||!f.at||!Number.isSafeInteger(f.size)||f.size<=0||
     f.size>fileLimit||briefingTeam(f.team)!==f.team||!f.team||!/^[a-f0-9]{64}$/.test(f.digest))||
     new Set(index.rows.map(f=>f.id)).size!==index.rows.length)throw Error('Document index unconfirmed.');
 return {rows:index.rows,revision:doc.revision};
}
export function lookup(rows:Entry[],id:string,team:Team){
 const match=rows.find(f=>f.id===id&&f.team===team);
 if(!match)throw new FileProblem('File unavailable in this briefing. Refresh documents.',404);
 return match;
}
export function verifyContents(f:Entry,doc:SharedDocument|null){
 const state=doc?.state as {base64:string};
 if(doc?.scope!==contentKey(f.id)||doc.revision!==1||typeof state?.base64!=='string')throw Error('Document missing.');
 const bytes=Buffer.from(state.base64,'base64');
 if(bytes.length!==f.size||digest(bytes)!==f.digest)throw Error('Document unconfirmed.');
 return bytes;
}
