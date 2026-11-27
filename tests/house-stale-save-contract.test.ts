import {expect,it} from 'vitest';
import {houseStaleMetadata} from '@/domain/house-stale-save';
const receipt=()=>({conflict:'HOUSE_METADATA_V1',expectedRevision:9,currentMetadata:{scope:'house',revision:10,updatedAt:'2026-11-27T17:00:00Z',updatedBy:'Synthetic'}});
it('recognizes only a matching rejection receipt, never a state or success receipt',()=>{expect(houseStaleMetadata(receipt(),9)).toEqual(receipt().currentMetadata)});
it.each([null,{}, {...receipt(),conflict:'OTHER'}, {...receipt(),expectedRevision:8}, {...receipt(),currentMetadata:{...receipt().currentMetadata,scope:'tools'}}, {...receipt(),currentMetadata:{...receipt().currentMetadata,revision:9}}, {...receipt(),currentMetadata:{...receipt().currentMetadata,revision:NaN}}, {...receipt(),currentMetadata:{...receipt().currentMetadata,updatedAt:undefined}}])('rejects unsupported/mismatched proof %#',value=>{expect(houseStaleMetadata(value,9)).toBeNull()});
