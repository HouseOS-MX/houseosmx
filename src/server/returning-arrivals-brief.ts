import type {DailyBriefOperationalView} from '@/domain/daily-brief-operational-view';
import type {ReturningArrivalsBaseline} from '@/domain/returning-arrivals';
import type {PublishedDailyHouseBrief} from './published-daily-house-brief';

/** Freeze this edition's source evidence. Existing published editions are never amended. */
export function withReturningArrivalsBrief(view:DailyBriefOperationalView,baseline:ReturningArrivalsBaseline|null|undefined):DailyBriefOperationalView{
 if(baseline===undefined)return view;
 const v=baseline?.view;
 const paragraphs=!v?['Returning arrivals could not be confirmed for this edition. Front Desk shows the current saved arrival list and pending histories.']:[
  `${v.reservations} recorded reservations still expected today${v.expectedGuests===null?'':` · ${v.expectedGuests} guests represented`}.`,
  v.returning.length?`${v.returning.length} confirmed returning guest${v.returning.length===1?'':'s'}: ${v.returning.map(g=>`${g.guestName}${g.retained?' (last-confirmed prior-stay evidence)':''}`).join(', ')}.`:v.confirmedReturning===0?'No returning guests in the complete matching arrival histories.':'Returning arrivals are not yet confirmed.',
  ...(v.pendingHistory?[`${v.pendingHistory} identified guest histories pending.`]:[]),
  ...(v.missingProfiles===null?['Full guest profile coverage not confirmed.']:v.missingProfiles?[`${v.missingProfiles} guest profiles missing.`]:[]),
  `Saved arrival membership ${baseline!.sourceAsOf}. Completed prior guest-ID stays only; later bookings and recovered history are shown at Front Desk without changing this published edition.`,
 ];
 return{...view,sections:[...view.sections,{title:'Returning guests arriving today.',paragraphs}]};
}

/** Comparison keys stay in the immutable stored edition, not in a Brief client payload. */
export function publicReturningArrivalsBrief(brief:PublishedDailyHouseBrief,canViewGuests:boolean):PublishedDailyHouseBrief{
 const strip=<T extends Pick<PublishedDailyHouseBrief,'data'|'operationalView'>>(edition:T):T=>{
  if(!edition.data?.guests||!Object.prototype.hasOwnProperty.call(edition.data.guests,'returningArrivalsBaseline'))return edition;
  const {returningArrivalsBaseline:_internal,...guests}=edition.data.guests;
  return{...edition,data:{...edition.data,guests},operationalView:!canViewGuests&&edition.operationalView?{...edition.operationalView,sections:edition.operationalView.sections.filter(s=>s.title!=='Returning guests arriving today.')}:edition.operationalView};
 };
 const current=strip(brief);
 return brief.publicationHistory?{...current,publicationHistory:brief.publicationHistory.map(row=>({...row,brief:strip(row.brief)}))}:current;
}
