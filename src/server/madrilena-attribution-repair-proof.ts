import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {SharedDocument} from './house-store';

// One captured incident, not a caller-selected patch or administrative API.
export const MADRILENA_REPAIR={propertyId:'8335835769864192',scope:'bar-inventory-standard:8335835769864192',revision:135,
 id:'4397dd90-a45d-4c54-88d2-353e8b2b781f',caseId:'MADRILENA_ATTRIBUTION_20261125',view:'madrilena-attribution-restoration-20261125',
 eventType:'BAR_UNIT_ATTRIBUTION_RESTORED',entityType:'BAR_UNIT_ATTRIBUTION_REPAIR',confirmedAt:'2026-11-25T17:37:09.728Z'} as const;
const original={actorName:'Jorge',actorPersonId:'PERSON-1788384155981-sntr',actorRole:'General Manager',actorUserCode:'21',actorUserId:'ba63942b-afbc-4bd0-9c4b-6ad6f186361f'};
const confirming={actorName:'Mario',actorPersonId:'person-mario',actorRole:'Owner',actorUserCode:'01',actorUserId:'011b99ea-ac60-41e3-a141-542d0c596ba8'};
const at='2026-10-01T15:28:34.117Z',legacyUuid='826d4047-ccbe-4f3d-8f13-01373a9abdb5',legacyId='IN-1788282017908';
const observedDraft={createdAt:'2026-09-02T05:12:39.888Z',humanAttribution:{updated:confirming},status:'DRAFT',thresholds:[],updatedAt:'2026-09-30T14:18:18.159Z',version:1};
const observedHistory={createdAt:at,humanAttribution:{publishedBy:confirming,updated:confirming},publishedAt:at,publishedBy:'Mario',status:'PUBLISHED',
 thresholdChange:{actor:'Mario',humanAttribution:{actor:confirming,updated:confirming},ideal:1.5,minimum:0.5,name:'indio',previousIdeal:null,previousMinimum:null,propertyId:MADRILENA_REPAIR.propertyId,supplyId:legacyId,supplyUuid:legacyUuid,timestamp:at},
 thresholds:[{ideal:1.5,minimum:0.5,name:'indio',supplyId:legacyId,supplyUuid:legacyUuid,unitLabel:'UNIT',updatedAt:at}],updatedAt:at,version:1};
type Json=any;
function sorted(value:Json):Json{return Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;}
export const repairStateHash=(state:unknown)=>createHash('sha256').update(JSON.stringify(sorted(state))).digest('hex');
export function prepareMadrilenaAttributionRepair(document:SharedDocument,reviewedHash:string){
 if(document.scope!==MADRILENA_REPAIR.scope||document.revision!==MADRILENA_REPAIR.revision||!/^[a-f0-9]{64}$/.test(reviewedHash)||repairStateHash(document.state)!==reviewedHash)throw Error('The reviewed saved revision or fingerprint changed. Stop for review.');
 const state=document.state as Json,rows=state?.history,target=state?.published?.thresholds?.filter((row:Json)=>row?.supplyUuid==='0b40af88-3bcd-4a40-8895-bd54553cf893');
 if(state?.published?.version!==124||!Array.isArray(rows)||rows.length!==124||target?.length!==1||!isDeepStrictEqual(state.draft,observedDraft))throw Error('The incident records changed. Stop for review.');
 const t=target[0];
 if(t.supplyId!=='IN-1793224742914'||t.minimum!==20||t.ideal!==35||t.unitLabel!=='MILLILITER'||t.updatedAt!=='2026-11-13T19:40:06.773Z'||!isDeepStrictEqual(t.unitConfirmation,{unit:'BOTTLE',actor:confirming,confirmedAt:MADRILENA_REPAIR.confirmedAt,rawPresentationName:null,rawPresentationUnit:'MILLILITER',pricePerUnitConfirmed:false}))throw Error('The legitimate bottle confirmation changed. Stop for review.');
 const matches=rows.map((row:Json,index:number)=>({row,index})).filter(({row}:Json)=>row?.version===1&&row.createdAt===at&&row.updatedAt===at&&row.publishedAt===at&&row.thresholdChange?.timestamp===at&&row.thresholdChange?.supplyUuid===legacyUuid&&row.thresholdChange?.supplyId===legacyId);
 if(matches.length!==1||!isDeepStrictEqual(matches[0].row,observedHistory))throw Error('The historical postimage is different or ambiguous. Stop for review.');
 const index=matches[0].index,next=structuredClone(state),paths:string[]=[];
 const restoreActor=(path:string)=>{const keys=path.split('/').slice(1);let object=next;for(const key of keys)object=object[key];for(const key of Object.keys(original) as Array<keyof typeof original>){object[key]=original[key];paths.push(path+'/'+key);}};
 restoreActor('/draft/humanAttribution/updated');
 for(const key of ['publishedBy','updated'])restoreActor(`/history/${index}/humanAttribution/${key}`);
 next.history[index].publishedBy='Jorge';paths.push(`/history/${index}/publishedBy`);
 next.history[index].thresholdChange.actor='Jorge';paths.push(`/history/${index}/thresholdChange/actor`);
 for(const key of ['actor','updated'])restoreActor(`/history/${index}/thresholdChange/humanAttribution/${key}`);
 if(paths.length!==27||!isDeepStrictEqual(next.published,state.published)||!isDeepStrictEqual(next.history.filter((_:Json,i:number)=>i!==index),rows.filter((_:Json,i:number)=>i!==index)))throw Error('Unexpected restoration scope.');
 return{state:next as unknown,beforeHash:reviewedHash,afterHash:repairStateHash(next),paths,historicalIndex:index};
}
