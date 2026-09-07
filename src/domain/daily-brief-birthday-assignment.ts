export type BirthdayObservationAssignment={label:string;owner:"Front Desk";by:"this evening"};

const firstName=(value:string)=>value.trim().split(/\s+/)[0]||value;

/** Tomorrow birthdays enter the immutable brief with a named observation owner. */
export function tomorrowBirthdayObservationAssignment(guestName:string):BirthdayObservationAssignment{
 return{label:`${firstName(guestName)} birthday observation and recommendation`,owner:"Front Desk",by:"this evening"};
}

