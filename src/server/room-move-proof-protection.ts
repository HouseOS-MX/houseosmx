import {isDeepStrictEqual} from 'node:util';

/** Generic House and Guest writers may preserve, but never manufacture or remove,
 * server-owned physical reconciliation. The bounded atomic writer owns changes. */
export function assertRoomMoveProofPreserved(before:unknown,after:unknown){
 const cases=(value:unknown)=>value&&typeof value==='object'&&Array.isArray((value as {guestCases?:unknown}).guestCases)?(value as {guestCases:Array<{id:string;roomMovePhysicalReconciliations?:unknown}>}).guestCases:[];
 const previous=new Map(cases(before).filter(c=>c.roomMovePhysicalReconciliations!==undefined).map(c=>[c.id,c.roomMovePhysicalReconciliations]));
 const next=new Map(cases(after).filter(c=>c.roomMovePhysicalReconciliations!==undefined).map(c=>[c.id,c.roomMovePhysicalReconciliations]));
 if(!isDeepStrictEqual(previous,next))throw Error('Room-move physical reconciliation is server-owned. Use the authorized physical reconciliation control.');
}
