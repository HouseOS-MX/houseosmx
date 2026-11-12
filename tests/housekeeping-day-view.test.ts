import {expect,it} from 'vitest';
import {confirmedPrelaunchMode,housekeepingWorkDateAllowed,canonicalHousekeepingActionDateAllowed} from '@/domain/housekeeping-day-view';
const property='8335835769864192',mode={propertyId:property,mode:'DEVELOPMENT',history:[]};
it('requires saved matching-property DEVELOPMENT proof without a go-live boundary',()=>{
 expect(confirmedPrelaunchMode(mode,property,1)).toBe(true);
 for(const value of [null,{}, {...mode,mode:'LIVE'},{...mode,mode:'PILOT'},{...mode,mode:'UNKNOWN'},{...mode,propertyId:'OTHER'},{...mode,goLiveAt:'2026-11-11T12:00:00Z'},{...mode,history:null},{...mode,history:[{from:'LIVE',to:'DEVELOPMENT'}]},{...mode,history:[{from:'DEVELOPMENT',to:'LIVE'}]},{...mode,history:[{}]}])expect(confirmedPrelaunchMode(value,property,1)).toBe(false);
 expect(confirmedPrelaunchMode(mode,property,0)).toBe(false);
});
it.each(['00:00','05:00','06:59'])('admits only the current calendar work date before 07:00 at %s in prelaunch',clock=>{
 const at=new Date(`2026-11-12T${clock}:00-06:00`);
 expect(housekeepingWorkDateAllowed('2026-11-12','2026-11-11',true,at)).toBe(true);
 expect(housekeepingWorkDateAllowed('2026-11-11','2026-11-11',true,at)).toBe(false);
 expect(housekeepingWorkDateAllowed('2026-11-12','2026-11-11',false,at)).toBe(false);
 expect(housekeepingWorkDateAllowed('2026-11-11','2026-11-11',false,at)).toBe(true);
});
it('keeps the existing 07:00 House boundary and rejects arbitrary past/future dates',()=>{
 const at=new Date('2026-11-12T07:00:00-06:00');
 for(const prelaunch of [true,false]){expect(housekeepingWorkDateAllowed('2026-11-12','2026-11-12',prelaunch,at)).toBe(true);for(const date of ['2026-11-11','2026-11-13'])expect(housekeepingWorkDateAllowed(date,'2026-11-12',prelaunch,at)).toBe(false);}
 expect(housekeepingWorkDateAllowed('2026-11-12','2026-11-11',true,at)).toBe(false);
});
it('preserves both exact canonical work dates around midnight/pre07 without allowing arbitrary past/future dates',()=>{
 const at=new Date('2026-11-12T00:01:00-06:00');
 expect(canonicalHousekeepingActionDateAllowed('2026-11-11',at)).toBe(true);expect(canonicalHousekeepingActionDateAllowed('2026-11-12',at)).toBe(true);
 expect(canonicalHousekeepingActionDateAllowed('2026-11-10',at)).toBe(false);expect(canonicalHousekeepingActionDateAllowed('2026-11-13',at)).toBe(false);
});
