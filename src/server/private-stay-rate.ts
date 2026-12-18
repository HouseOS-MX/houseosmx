import {privateLedger,privateProperty,type PrivateLedger} from '@/domain/private-stay-rate';
import {getSharedDocumentRaw} from './house-store';

export const stayScope='private-stay-charges-v1:'+privateProperty;
export async function savedStayLedger(today:string):Promise<PrivateLedger|null>{
  try{
    const record=await getSharedDocumentRaw(stayScope);
    return record?.scope===stayScope?privateLedger(record.state,today):null;
  }catch{
    // Keep occupancy, net revenue and availability independent of pricing coverage.
    return null;
  }
}
