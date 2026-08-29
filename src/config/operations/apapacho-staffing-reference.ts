export type StaffingAssignment = {
  date:string;
  day:string;
  fd7to14?:string;
  fd11to16?:string;
  fd14to21?:string;
  fd16to21?:string;
  activity?:string;
  activityOwner?:string;
  bar13to18?:string;
  barAdditional?:string;
  bar18to23?:string;
};

// Transcribed from the real weekly operations schedule shared for 10–16 Aug 2026.
// The middle bar column's header is not legible in the source image, so it is intentionally
// stored as "barAdditional" rather than assigning a time window that was not explicitly visible.
export const apapachoStaffingReference:StaffingAssignment[]=[
  {date:"2026-08-10",day:"Mon",fd7to14:"Jair",fd11to16:"Cassius",fd14to21:"Ivanna",fd16to21:"Ellie",activity:"Trivia",activityOwner:"Riva",bar13to18:"Kath (1–8)",barAdditional:"Shamed (4–11)",bar18to23:"Lucas B"},
  {date:"2026-08-11",day:"Tue",fd7to14:"Jair",fd11to16:"Lucas",fd14to21:"Tanya",fd16to21:"Cassius",activity:"Lucha Libre",activityOwner:"Ellie",bar13to18:"Shamed (1–8)",barAdditional:"Yoann (5–12)",bar18to23:"Lucas B 5–6 & 7–12am"},
  {date:"2026-08-12",day:"Wed",fd7to14:"Ivanna",fd11to16:"Victoria",fd14to21:"Tanya",fd16to21:"Lucas",activity:"Karaoke (7:45–11)",activityOwner:"Riva",bar13to18:"Kath (1–8)",barAdditional:"Shamed (4–11)",bar18to23:"Cassius"},
  {date:"2026-08-13",day:"Thu",fd7to14:"Michael",fd11to16:"Lucas B",fd14to21:"Jair",activity:"Beerpong Ref (7:30–11)",activityOwner:"Tanya",bar13to18:"Shamed (1–8)",barAdditional:"Yoann (5–12)",bar18to23:"Cassius 7–12am"},
  {date:"2026-08-14",day:"Fri",fd7to14:"Jair",fd11to16:"Michael",fd14to21:"Ivanna",fd16to21:"Lucas",activity:"Mercado",activityOwner:"Cassius",bar13to18:"Shamed (1–8)",barAdditional:"Sham & Yoann (4–12)",bar18to23:"Ellie 7–12am"},
  {date:"2026-08-15",day:"Sat",fd7to14:"Ivanna",fd11to16:"Michael",fd14to21:"Jair",fd16to21:"Lucas",activity:"Xochimilco (10am–6pm)",activityOwner:"Huichi",bar13to18:"Yoann (1–8)",barAdditional:"Kath (5–12)",bar18to23:"Lucas B 7–12am"},
  {date:"2026-08-16",day:"Sun",fd7to14:"Arianna",fd11to16:"Lucas",fd14to21:"Ivanna",fd16to21:"Nils",activity:"La Lagunilla",activityOwner:"Michael",bar13to18:"Kath (1–8)",barAdditional:"Yoann (4–11)",bar18to23:"Lucas B"},
];

export const fridayReference=apapachoStaffingReference.find(x=>x.day==="Fri")!;
