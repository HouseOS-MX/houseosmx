import {moneyDomain} from '@/domain/overview-money';

export function collectionDocument(date:string,netCollected:number,confirmedAt:string,revision=2){
 const propertyId='8335835769864192',domain=moneyDomain(date);
 return {scope:'canonical:'+propertyId+':'+domain,revision,state:{schemaVersion:1,domain,source:'CLOUDBEDS_OVERVIEW_MONEY',propertyId,serviceDate:date,syncedAt:confirmedAt,
  data:{schemaVersion:1,propertyId,date,currency:'MXN',cash:{basis:'TRANSACTION_WINDOW',confirmedAt,lastAttemptAt:confirmedAt,outcome:'CONFIRMED',reason:'',value:{currency:'MXN',collected:Math.max(0,netCollected),refunds:Math.max(0,-netCollected),netCollected}},ledger:null,forecast:null}}};
}
