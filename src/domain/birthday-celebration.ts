import type {GuestMomentRecord} from './guest-moments';
export type BirthdayCelebrationCandidate={parentKey:string;guestName:string;guestID:string;reservationID:string;birthdayDate:string;checkIn:string;checkOut:string;confirmedAt:string};
export type BirthdayCelebrationProjection={date:string;phase:'CURRENT'|'UNAVAILABLE';confirmedAt:string|null;candidates:BirthdayCelebrationCandidate[];detail:string};
export const celebrationKey=(parentKey:string)=>`${parentKey}:celebration`;
export const momentExecutionDate=(record:GuestMomentRecord)=>record.celebrationDate||record.birthdayDate;
export function calendarDay(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
export const unavailableCelebrations=(date:string):BirthdayCelebrationProjection=>({date,phase:'UNAVAILABLE',confirmedAt:null,candidates:[],detail:'Current saved DOB and checked-in stay confirmation are required. Unavailable evidence is not an empty birthday history.'});
