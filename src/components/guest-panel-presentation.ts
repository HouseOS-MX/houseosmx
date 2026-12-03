/** Presentation only: retain the original clock in the time element's dateTime. */
export function guestPanelTime(value:string|null|undefined){
 const at=value?Date.parse(value):NaN;
 if(!Number.isFinite(at))return 'Confirmation time unavailable';
 return new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(at))+' CDMX';
}
export function guestPanelHeadline(message:string){return message.split(/(?<=[.!?])\s+/)[0]||message;}
