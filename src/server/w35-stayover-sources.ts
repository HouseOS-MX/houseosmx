import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {stayoverConditionSources} from "@/domain/stayover-condition";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";

export async function currentStayoverObservations(){
 const today=await getCanonicalCloudbedsToday();
 return stayoverConditionSources(today.data.inHouse,today.data.housekeeping,today.data.date,today.data.property?.id).map(source=>{
  const mapping=mapCloudbedsUnit(source.roomID,source.roomName);
  return{...source,houseRoomId:mapping.houseRoomId||null,mappingConfidence:mapping.confidence};
 });
}
