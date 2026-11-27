export const HOUSE_STALE_SAVE_HEADER='x-houseos-house-stale-save';
export const HOUSE_STALE_SAVE_CAPABILITY='metadata-v1';

export type HouseStaleMetadata={scope:'house';revision:number;updatedAt:string|null;updatedBy:string|null};

/** A rejection receipt, never a canonical state or permission grant. */
export function houseStaleMetadata(value:unknown,expectedRevision:number):HouseStaleMetadata|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const body=value as Record<string,unknown>;
 const metadata=body.currentMetadata;
 if(body.conflict!=='HOUSE_METADATA_V1'||body.expectedRevision!==expectedRevision||!metadata||typeof metadata!=='object'||Array.isArray(metadata))return null;
 const row=metadata as Record<string,unknown>;
 if(row.scope!=='house'||!Number.isSafeInteger(row.revision)||Number(row.revision)<=expectedRevision)return null;
 if(row.updatedAt!==null&&typeof row.updatedAt!=='string'||row.updatedBy!==null&&typeof row.updatedBy!=='string')return null;
 return {scope:'house',revision:Number(row.revision),updatedAt:row.updatedAt as string|null,updatedBy:row.updatedBy as string|null};
}
