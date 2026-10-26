import {getSharedDocumentRaw,readWorldBarEventRows,type WorldBarEventRow} from './house-store';
import {decodeWorldBarState,worldBarScope,WorldBarError} from '@/domain/world-at-bar';
import {aggregateWorldBarHistory,historyEvent,historyWindows} from '@/domain/world-bar-history';

/** Reads only the relevant audit tail plus coverage anchors; never the retained population. */
export async function readWorldBarHistory(property:string,at?:string){
 const doc=await getSharedDocumentRaw(worldBarScope(property));
 if(!doc||!Number.isSafeInteger(doc.revision)||doc.revision<1)throw new WorldBarError('Retained game history is unavailable.',503);
 decodeWorldBarState(doc.state);
 // A commit that completes during the document read belongs to this snapshot.
 const snapshotAt=at??new Date().toISOString(),window=historyWindows(snapshotAt),revision=doc.revision;
 const [first,anchorRows]=await Promise.all([
  readWorldBarEventRows(property,{revision:1,limit:2}),
  readWorldBarEventRows(property,{throughRevision:revision,occurredBefore:window.from,revisionOrder:'desc',limit:1})
 ]);
 if(first.length!==1)throw new WorldBarError('Retained game history is incomplete.',503);
 const anchor=anchorRows[0]??null,rows:WorldBarEventRow[]=[];let afterRevision:number|undefined;
 // No lower revision filter on the first page: clock-order anomalies must fail closed.
 for(let page=0;page<11;page++){
  const batch=await readWorldBarEventRows(property,{throughRevision:revision,occurredFrom:window.from,afterRevision,revisionOrder:'asc',limit:1000});rows.push(...batch);
  if(rows.length>10000)throw new WorldBarError('Historical game window exceeds the safe read bound.',503);
  if(batch.length<1000)break;
  const next=historyEvent(batch.at(-1)!).revision;if(afterRevision!==undefined&&next<=afterRevision)throw new WorldBarError('Historical game pagination is incomplete.',503);afterRevision=next;
 }
 return aggregateWorldBarHistory({at:snapshotAt,revision,first:first[0],anchor,rows});
}
