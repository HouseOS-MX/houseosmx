import type {PublishedDailyHouseBrief} from '@/server/published-daily-house-brief';

export const returningNames=['Avery Example','Blair Example','Casey Example','Drew Example','Ellis Example'];
export const retainedReturningParagraph='5 returning guests are positively identified. Use that history to make the welcome personal and learn what matters on this visit. History coverage is partial; this is not a complete returning-guest list.';

/** Synthetic saved edition predating the display correction; no source refresh needed. */
export function returningNamesPublication():PublishedDailyHouseBrief{
 const date='2026-11-04';
 return{version:1,date,briefTime:'07:00',generatedAt:`${date}T13:05:00Z`,sourceSnapshotGeneratedAt:`${date}T13:00:00Z`,
  operationalView:{version:1,sections:[{title:'Guest intelligence and opportunities.',paragraphs:[retainedReturningParagraph,'Keep this saved paragraph unchanged.']}],successConditions:['Keep the saved success condition.'],commitments:[]},
  data:{today:null,turnover:null,guests:{ok:true,date,birthdayHorizonDays:7,upcomingBirthdays:[],returningGuests:returningNames.map((guestName,index)=>({reservationID:`SYN-STAY-${index}`,guestID:`SYN-GUEST-${index}`,guestName,checkIn:'2026-11-01',checkOut:'2026-11-06',stayCount:2,lastStayDate:'2026-09-01'})),returningGuestsStatus:'PARTIAL',nationalities:{countries:[],representedGuests:0,unknownGuests:5,totalGuests:5},guestDataCoverage:{expectedGuests:5,dobKnown:5,dobUnknown:0,dobCoverageStatus:'AVAILABLE'},birthdayPlanning:{}},guestMoments:{},programming:[],coverage:[],exceptions:[]},
 };
}
