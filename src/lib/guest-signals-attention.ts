type AttentionStorage=Pick<Storage,'getItem'|'setItem'>;

export const guestSignalAttentionKey=(userId:string,propertyId:string)=>
  `houseos:guest-signal-attention:v1:${encodeURIComponent(userId)}:${encodeURIComponent(propertyId)}`;

/** Only opaque IDs are remembered. Failed/corrupt storage keeps the dot steady. */
export function claimGuestSignalAttention(storage:AttentionStorage,key:string,ids:readonly string[]):boolean{
  const current=[...new Set(ids.filter(id=>typeof id==='string'&&id.length>0))].sort();
  if(!current.length)return false;
  try{
    const raw=storage.getItem(key),saved:unknown=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(saved)||saved.some(id=>typeof id!=='string')){
      storage.setItem(key,JSON.stringify(current));return false;
    }
    const seen=new Set<string>(saved);
    const fresh=current.filter(id=>!seen.has(id));
    if(!fresh.length)return false;
    storage.setItem(key,JSON.stringify([...new Set([...saved,...current])].sort()));
    return true;
  }catch{return false;}
}
