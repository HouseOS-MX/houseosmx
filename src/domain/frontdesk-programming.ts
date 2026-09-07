/** Front Desk acknowledgements are separate from event readiness and completion. */
export const frontDeskProgrammingScope=/^frontdesk-programming-\d{4}-\d{2}-\d{2}$/;
const checkKey=/^.+:(details|brief|owner|readiness|guest-impact)$/;

export function programmingChecksWriteError(value:unknown):string|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return "Event checks must be a checklist object.";
 for(const [key,checked] of Object.entries(value)){
  if(!checkKey.test(key)||typeof checked!=="boolean")return "Event checks accept only the five Front Desk acknowledgements with true or false values.";
 }
 return null;
}
