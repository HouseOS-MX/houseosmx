import {seedRuntime} from '@/simulator/seed';
import {prepareHouseStateForWrite} from '@/server/shared-state-policy';
import {masterAccessProfile} from '@/config/access/permissions';
export const bytes=(v:unknown)=>Buffer.byteLength(JSON.stringify(v));
export const preparedHouse=(v:Record<string,unknown>)=>{const {role,simulation,simulationRoomSignals,simulationEventSignals,...shared}=v;return prepareHouseStateForWrite(shared,masterAccessProfile)};
/** Synthetic names/content only. Byte targets are aggregate saved metadata;
 * no Production rows, personal details or credentials are used. */
export function houseSaveFixture(){
 const assignments=Array.from({length:123},(_,i)=>({id:'SYN-SHIFT-'+i,date:'2026-11-09',function:'Bar',position:'Synthetic coverage',person:'Synthetic operator '+i,personId:'SYN-PERSON-'+i,start:'18:00',end:'23:00',location:'Synthetic bar',notes:'Synthetic scheduling evidence. '.repeat(5)}));
 const roster={weekStart:'2026-11-09',publishedAt:'2026-11-09T18:00:00Z',assignments};
 const state:any={...seedRuntime,operatingDate:'2026-11-09',publishedRoster:roster,tasks:Array.from({length:450},(_,i)=>({id:'SYN-TASK-'+i,title:'Synthetic current obligation',status:'OPEN',owner:'Bar',notes:'Synthetic task detail. '.repeat(42)})),auditTrail:Array.from({length:191},(_,i)=>i<20?{id:'SYN-AUDIT-'+i,type:'ROSTER',before:roster,after:roster,record:'Synthetic retained roster',padding:''}:{id:'SYN-AUDIT-'+i,type:'FRONT_DESK_AUTOMATION',record:'Synthetic retained event'}),guestCases:[{id:'SYN-CASE',padding:''}],developmentTaskArchive:Array.from({length:63},(_,i)=>({operatingDate:'synthetic-day-'+i,tasks:[{id:'SYN-REPEATED',record:'Synthetic ordered history'}]}))};
 state.auditTrail[0].padding='x'.repeat(4_706_634-bytes(preparedHouse(state)));
 // Match the compact operational snapshot aggregate without copying its data.
 const {developmentTaskArchive,...operational}=state;state.guestCases[0].padding='g'.repeat(5_537_348-bytes(operational));
 const nextRoster={...roster,publishedAt:'2026-11-09T19:00:00Z',assignments:assignments.map((r,i)=>i===0?{...r,notes:r.notes+' Legitimate synthetic assignment correction.'}:r)};
 const next={...state,publishedRoster:nextRoster,auditTrail:[{id:'SYN-AUDIT-NEW',type:'ROSTER',record:'Synthetic roster published',before:roster,after:nextRoster},...state.auditTrail].slice(0,250)};
 return{state,next};
}
