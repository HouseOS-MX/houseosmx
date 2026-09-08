import {expect,it} from 'vitest';
import {buildPreviewGuestSource,type PreviewGuestFixtureConfig} from '@/server/preview-guest-fixtures';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
const config:PreviewGuestFixtureConfig={enabled:true,runTag:'PR65-PR80-ACCEPT',operatingDate:'2026-09-08',birthdaySource:'READY',startedAt:'2026-09-08T15:00:00Z',expiresAt:'2026-09-08T19:00:00Z'};
const queue=(scenario:PreviewGuestFixtureConfig['currentDayScenario'])=>buildCloudbedsOperationsQueue(buildPreviewGuestSource({...config,currentDayScenario:scenario}).today);
it('current checked-in departure remains blocked even after scheduled checkout time',()=>{
 const rows=queue('IN_HOUSE').turnover;expect(rows).toHaveLength(1);expect(rows[0].dueAt).toBe('Departure unresolved');expect(rows[0].workReleased).toBe(false);
});
it('authoritative checkout releases the same exact bed without elapsed-time inference',()=>{
 const before=queue('IN_HOUSE').turnover[0],after=queue('CHECKED_OUT').turnover[0];
 expect(after.roomID).toBe(before.roomID);expect(after.kind).toBe('TURNOVER');expect(after.workReleased).toBe(true);expect(after.dueAt).not.toBe('Departure unresolved');
});
it('a new current occupant prevents cleaning release of the previous guest bed',()=>{expect(queue('REOCCUPIED').turnover).toHaveLength(0)});
it('an occupied stayover is not invented as a departed turnover',()=>{expect(queue('STAYOVER').turnover).toHaveLength(0)});
