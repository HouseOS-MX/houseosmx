import {operatingDateFor} from '@/domain/operating-day';
import {getSharedDocument,getSharedDocumentMetadata,storageMode,type SharedDocument} from './house-store';

type Metadata=NonNullable<Awaited<ReturnType<typeof getSharedDocumentMetadata>>>;
type Snapshot={source:string;revision:number;updatedAt:string;updatedBy:string;operatingDate:string;serialized:string;expiresAt:number};
type Readback={document:SharedDocument|null;readSource:'CANONICAL'|'REVISION_REVALIDATED'};
let retained:Snapshot|null=null;
let observed:{source:string;version:Metadata}|null=null;
const pending=new Map<string,Promise<string>>();
const MAX_BYTES=32*1024*1024;
const RETENTION_MS=60_000;

const sourceIdentity=()=>JSON.stringify([
  process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'',
  process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192',
]);
const validMetadata=(value:Metadata)=>value.scope==='house'&&Number.isSafeInteger(value.revision)&&value.revision>=1
  &&typeof value.updatedAt==='string'&&Number.isFinite(Date.parse(value.updatedAt))&&typeof value.updatedBy==='string';
const sameVersion=(a:Metadata,b:Metadata)=>a.revision===b.revision&&a.updatedAt===b.updatedAt&&a.updatedBy===b.updatedBy;

/** Response/readback only. Never use this snapshot as a write or rollover before-image.
 * Fresh canonical metadata is required on every call; elapsed time never proves freshness.
 * Keep one bounded serialized snapshot, and return a detached copy even on its first read.
 * The caller must authorize and apply the existing field/Person projection independently. */
export async function readSharedHouseResponse(knownMetadata?:Metadata|null):Promise<Readback>{
  if(storageMode()!=='supabase')return {document:await getSharedDocument('house'),readSource:'CANONICAL'};
  const source=sourceIdentity();
  if(observed?.source!==source)observed=null;
  if(retained&&(retained.source!==source||retained.expiresAt<=Date.now()))retained=null;
  const metadata=knownMetadata===undefined?await getSharedDocumentMetadata('house'):knownMetadata;
  if(source!==sourceIdentity())throw new Error('House readback source changed while reading.');
  if(!metadata){
    if(observed)throw new Error('Previously confirmed House metadata is unavailable.');
    return {document:null,readSource:'CANONICAL'};
  }
  if(!validMetadata(metadata)){retained=null;throw new Error('House readback metadata is unavailable.');}
  if(observed&&(metadata.revision<observed.version.revision
    ||metadata.revision===observed.version.revision&&!sameVersion(metadata,observed.version))){
    throw new Error('House metadata moved backwards or changed its version identity.');
  }
  observed={source,version:{...metadata}};
  if(retained?.source===source&&retained.operatingDate===operatingDateFor()&&sameVersion(metadata,{scope:'house',...retained})){
    return {document:JSON.parse(retained.serialized) as SharedDocument,readSource:'REVISION_REVALIDATED'};
  }
  const key=JSON.stringify([source,metadata.revision,metadata.updatedAt,metadata.updatedBy]);
  let request=pending.get(key);
  if(!request){
    if(pending.size>=8)throw new Error('House readback is busy. Nothing was saved.');
    request=(async()=>{
      const document=await getSharedDocument('house');
      if(source!==sourceIdentity())throw new Error('House readback source changed while reading.');
      if(!document||!validMetadata(document)||document.revision<metadata.revision
        ||document.revision===metadata.revision&&!sameVersion(metadata,document)
        ||(document.state as {operatingDate?:unknown})?.operatingDate!==operatingDateFor()){
        throw new Error('House readback is incomplete or older than its canonical metadata.');
      }
      if(!observed||observed.source!==source||observed.version.revision<document.revision){
        observed={source,version:{scope:'house',revision:document.revision,updatedAt:document.updatedAt,updatedBy:document.updatedBy}};
      }
      const serialized=JSON.stringify(document);
      if(Buffer.byteLength(serialized)<=MAX_BYTES&&source===sourceIdentity()
        &&(!observed||observed.source!==source||observed.version.revision<=document.revision)
        &&(!retained||retained.source!==source||retained.revision<=document.revision)){
        retained={source,revision:document.revision,updatedAt:document.updatedAt,updatedBy:document.updatedBy,operatingDate:operatingDateFor(),serialized,expiresAt:Date.now()+RETENTION_MS};
      }
      return serialized;
    })();
    pending.set(key,request);
    const own=request;
    const remove=()=>{if(pending.get(key)===own)pending.delete(key);};
    void own.then(remove,remove);
  }
  // Concurrent callers receive separate objects from one immutable full read.
  return {document:JSON.parse(await request) as SharedDocument,readSource:'CANONICAL'};
}
