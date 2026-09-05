import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {normalizeRoomMoveLedger,reconcileRoomMoveLedger,roomMovesForOperatingDate,type RoomMoveLedger} from "@/domain/room-move";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const SCOPE="cloudbeds-room-move-ledger-v1";

export async function reconcileCloudbedsRoomMoves(snapshot:CloudbedsTodaySnapshot){
 for(let attempt=0;attempt<5;attempt++){
  const doc=await getSharedDocument(SCOPE);const current=normalizeRoomMoveLedger(doc?.state);const next=reconcileRoomMoveLedger(current,snapshot);
  if(JSON.stringify(next)===JSON.stringify(current))return{ledger:current,moves:roomMovesForOperatingDate(current,snapshot.date),revision:doc?.revision||0};
  const saved=await saveSharedDocument(SCOPE,next,doc?.revision||0,"SYSTEM · Cloudbeds room-move reconciliation");
  if(saved.ok)return{ledger:next,moves:roomMovesForOperatingDate(next,snapshot.date),revision:saved.document.revision};
 }
 throw new Error("Cloudbeds room assignment state changed concurrently and could not be reconciled.");
}

export async function getCloudbedsRoomMoveLedger():Promise<RoomMoveLedger>{return normalizeRoomMoveLedger((await getSharedDocument(SCOPE))?.state);}
