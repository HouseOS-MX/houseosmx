import styles from './RoomMoveDisclosure.module.css';

/** A repeated account is disclosure only; its case and actions stay separate. */
export function GuestCaseNarrative({detail,caseId,repeated=false}:{detail:string;caseId:string;repeated?:boolean}){
 return repeated&&typeof detail==='string'&&detail.length>240?<details className={styles.narrative}><summary>Case {caseId} · repeated narrative</summary><p>{detail}</p></details>:<p>{detail}</p>;
}
