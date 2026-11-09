import type {EventParticipation} from '@/domain/event-participation';

export function EventParticipationSummary({value}:{value:EventParticipation}){
 return <section aria-label="Recorded participation" style={{minWidth:0}}>
  <div className="event-plan-fields">
   <div><span className="eyebrow">{value.participantLabel}</span><p><b>{value.participants??'Unavailable'}</b> · {value.participantVerification.replaceAll('_',' ')}</p></div>
   <div><span className="eyebrow">Recorded in-house guests · {value.date??'date unavailable'}</span><p><b>{value.guestsInHouse??'Unavailable'}</b> · {value.occupancyVerification.replaceAll('_',' ')}</p></div>
   <div><span className="eyebrow">In-house participation</span><p><b>{value.ratePct===null?'Unavailable':`${value.ratePct.toFixed(1)}%`}</b></p></div>
   <div><span className="eyebrow">Outside attendees · separate</span><p>{value.outsideParticipants??'Not separately established'}</p></div>
  </div>
  <p className="policy">{value.reason}</p>
  {(value.averageAttendance!==null||value.peakAttendance!==null)&&<p className="policy">Recorded average attendance: {value.averageAttendance??'Unavailable'} · Recorded peak attendance: {value.peakAttendance??'Unavailable'}. These are not unique in-house participant counts.</p>}
  {(value.participantSource||value.occupancySource)&&<details><summary>Saved count sources</summary><p>Participant source: {value.participantSource||'Not recorded'} · Occupancy source: {value.occupancySource||'Not recorded'}. Values belong to this saved occurrence; entry time is not the event date. Source wording is retained, not independently reverified here.</p></details>}
 </section>;
}
