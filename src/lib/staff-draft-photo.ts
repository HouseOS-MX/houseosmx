// The tab's staff-scoped draft holds the random lookup key. Other accounts
// and other tabs never enumerate photos. Expire orphaned photos on next use.
type PhotoEntry={id:string;file:File;savedAt:number};
const lifetime=24*60*60*1000;

async function transaction<T>(work:(store:IDBObjectStore,done:(result:T)=>void)=>void):Promise<T>{
 const database=await new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('houseos-draft-photos',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('photos',{keyPath:'id'});
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
 try{
  return await new Promise<T>((resolve,reject)=>{
   let result:T;
   const tx=database.transaction('photos','readwrite');
   tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error);
   work(tx.objectStore('photos'),value=>{result=value;});
  });
 }finally{database.close();}
}
export async function saveDraftPhoto(id:string,file:File){
 await transaction<void>(store=>{
  store.put({id,file,savedAt:Date.now()} satisfies PhotoEntry);
  const cursor=store.openCursor();
  cursor.onsuccess=()=>{
   const row=cursor.result;
   if(row){if(row.value.savedAt<Date.now()-lifetime)row.delete();row.continue();}
  };
 });
}
export function readDraftPhoto(id:string){
 return transaction<File|null>((store,done)=>{
  const request=store.get(id);
  request.onsuccess=()=>{
   const row=request.result as PhotoEntry|undefined;
   if(row&&row.savedAt<Date.now()-lifetime){store.delete(id);done(null);}
   else done(row?.file||null);
  };
 });
}
export function removeDraftPhoto(id:string){return transaction<void>(store=>{store.delete(id);});}
