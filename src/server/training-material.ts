import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {homedir} from 'node:os';
import {privateEvidenceConfig,authHeaders} from './evidence-store';
import {uploadLimit} from '@/domain/training-library';
import type {TrainingFile} from '@/domain/tools';

export class TrainingInputError extends Error{}
const docx='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export async function inspectMaterial(file:File){
 if(!file.size||file.size>uploadLimit)throw new TrainingInputError('Choose a non-empty file under 4 MB.');
 const bytes=Buffer.from(await file.arrayBuffer());
 const magic=bytes.subarray(0,8).toString('hex');
 const ext=file.name.split('.').pop()?.toLowerCase();
 const type=ext==='pdf'&&magic.startsWith('255044462d')?'application/pdf':
  ext==='docx'&&magic.startsWith('504b0304')&&bytes.includes('word/document.xml')&&bytes.includes('[Content_Types].xml')&&!bytes.includes('vbaProject.bin')?docx:
  ext==='png'&&magic==='89504e470d0a1a0a'?'image/png':
  (ext==='jpg'||ext==='jpeg')&&magic.startsWith('ffd8ff')?'image/jpeg':
  ext==='webp'&&magic.startsWith('52494646')&&bytes.subarray(8,12).toString()==='WEBP'?'image/webp':'';
 if(!type)throw new TrainingInputError('Choose a PDF, DOCX, JPEG, PNG or WebP file that matches its extension.');
 const name=file.name.replace(/[^\p{L}\p{N} ._()-]/gu,'_').slice(-110);
 const material:TrainingFile={id:randomUUID(),name,type,size:file.size};
 return {material,bytes};
}

// Files have opaque immutable identities. Never accept a path from the browser.
async function object(file:TrainingFile,body?:Buffer){
 if(!/^[a-f0-9-]{36}$/.test(file.id))throw Error('Invalid attachment.');
 const key='training/8335835769864192/'+file.id;
 const config=privateEvidenceConfig();
 if(!config){
  const path=join(process.env.HOUSEOS_EVIDENCE_PATH||join(homedir(),'.houseos','evidence'),key);
  if(!body)return readFile(path);
  await mkdir(dirname(path),{recursive:true});await writeFile(path,body,{flag:'wx'});return;
 }
 const bucket=encodeURIComponent(config.bucket),headers=authHeaders(config);
 const base=config.url+'/storage/v1/';
 const info=await fetch(base+'bucket/'+bucket,{headers,cache:'no-store'});
 if(!info.ok||(await info.json()).public!==false)throw Error('Private training storage unavailable.');
 const res=await fetch(base+'object/'+(body?'':'authenticated/')+bucket+'/'+key,{
  method:body?'POST':'GET',headers:body?{...headers,'content-type':file.type,'x-upsert':'false'}:headers,
  body:body?new Uint8Array(body):undefined,cache:'no-store'
 });
 if(!res.ok)throw Error('Training storage unavailable.');
 if(!body)return Buffer.from(await res.arrayBuffer());
}

export async function storeMaterial(input:Awaited<ReturnType<typeof inspectMaterial>>){
 await object(input.material,input.bytes);
 const stored=await object(input.material);
 if(!stored?.equals(input.bytes))throw Error('File readback failed.');
}
export async function downloadMaterial(file:TrainingFile){
 const bytes=await object(file);
 if(!bytes||bytes.length!==file.size)throw Error('Incomplete file.');
 return new Response(new Uint8Array(bytes),{headers:{
  'Content-Type':file.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; sandbox",
  'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replaceAll('(', '%28').replaceAll(')','%29')
 }});
}
