import {dormBedIds,type TurnoverAcceptanceCriterion} from './turnover-acceptance';

// This order is part of the stored V1 standard. Shared checks have their own
// evidence and never count as a second physical inspection of a bed.
const labels=[
 "Correct room and bed number verified",
 "Fresh, clean fitted sheet properly secured",
 "Fresh, clean top sheet properly tucked",
 "Fresh, clean pillowcase",
 "All bedding free of stains, hair and damage",
 "No signs of bedbugs or other pests",
 "Bed properly made according to house standards",
 "No previous guest belongings remain",
 "Area underneath this bed clean",
 "Bed frame clean, stable and secure",
 "Headboard and surrounding surfaces dust-free",
 "Bed walls and surrounding panels free of stains, marks, dust and hair",
 "Reading light working",
 "Electrical outlets working",
 "Privacy curtain clean and undamaged",
 "Privacy curtain opens and closes smoothly",
 "Locker completely empty of previous guest belongings",
 "Interior clean, dry and odor-free",
 "Exterior clean and dust-free",
 "Inside of locker door clean",
 "Door opens and closes properly",
 "Hinges and handles secure",
 "Locking mechanism working correctly",
 "Locker number clearly visible",
 "No damage or sharp edges",
 "No unresolved defects affecting occupancy",
 "Bed and locker guest-ready",
 "Authorized inspector physically verified the bed and locker",
];
export const dormBedChecks:TurnoverAcceptanceCriterion[]=labels.map((label,i)=>({label,id:dormBedIds[i]}));
export const dormGroups=[
 ['Bed and bedding',dormBedChecks.slice(0,9)],
 ['Bed equipment and functionality',dormBedChecks.slice(9,16)],
 ['Locker',dormBedChecks.slice(16,25)],
 ['Final verification',dormBedChecks.slice(25)],
] as const;
export const sharedChecks=[
 "Floor swept, mopped and dry",
 "Corners and skirting boards dust-free",
 "Shared surfaces clean and dust-free",
 "Windows and mirrors clean",
 "Curtains clean and properly positioned",
 "Door handles and light switches clean",
 "Trash bins emptied with fresh liners",
 "No unpleasant odors",
 "Room lighting working",
 "Fans or air conditioning working, where applicable",
 "Entrance door and lock functioning correctly",
 "Overall dorm presentation meets house standards",
].map((label,i)=>({label,id:'DORM_ROOM_V1_'+(i+1)}));

export type DormReview={room:string;day:string;version:number;at:string;by:string;workId:string;checks:string[];failure?:string};
export type DormReviews=Record<string,DormReview>;
export type DormInput={day:string;room:string;version:number;checks:string[]};
export function completeRoomChecks(ids:unknown):ids is string[]{
 return Array.isArray(ids)&&ids.length===sharedChecks.length&&sharedChecks.every(c=>ids.includes(c.id));
}
