import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const store=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:store.get,saveSharedDocument:store.save}));
import {refreshRecurringActivityHorizon} from '@/server/activity-recurrence-store';
import {saveRecurringSeries} from '@/domain/activity-recurrence';
import {boundaryClock,recurrenceSeries,recurrenceState} from './fixtures/recurring-activity';
beforeEach(()=>{vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-10T06:00:00Z'));store.save.mockResolvedValue({ok:true})});
afterEach(()=>vi.useRealTimers());
describe('existing canonical recurrence horizon writer',()=>{
 it('materializes the rolling horizon without losing historical occurrences',async()=>{const state=saveRecurringSeries(recurrenceState(),recurrenceSeries(),boundaryClock()).state;store.get.mockResolvedValue({state,revision:10});await expect(refreshRecurringActivityHorizon()).resolves.toMatchObject({ok:true,created:1,series:1});expect(store.save).toHaveBeenCalledWith('tools',expect.objectContaining({calendarEvents:expect.arrayContaining([state.calendarEvents[0]])}),10,'SYSTEM · Recurring Activities')});
 it('reads the newer canonical document after a revision conflict and preserves unrelated truth',async()=>{const state=saveRecurringSeries(recurrenceState(),recurrenceSeries(),boundaryClock()).state,newer={...state,marketingItems:[{id:'newer'}]};store.get.mockResolvedValueOnce({state,revision:10}).mockResolvedValueOnce({state:newer,revision:11});store.save.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true});await expect(refreshRecurringActivityHorizon()).resolves.toMatchObject({ok:true});expect(store.save.mock.calls[1][1].marketingItems).toEqual(newer.marketingItems);expect(store.save.mock.calls[1][2]).toBe(11)});
 it('fails explicitly after bounded conflicts without claiming successful persistence',async()=>{store.get.mockResolvedValue({state:saveRecurringSeries(recurrenceState(),recurrenceSeries(),boundaryClock()).state,revision:10});store.save.mockResolvedValue({ok:false});await expect(refreshRecurringActivityHorizon()).rejects.toThrow('no recurrence changes were saved');expect(store.save).toHaveBeenCalledTimes(4)});
 it('does not materialize operational data when there is no recurrence source',async()=>{store.get.mockResolvedValue({state:recurrenceState(),revision:10});await expect(refreshRecurringActivityHorizon()).resolves.toMatchObject({ok:true,created:0,series:0});expect(store.save).not.toHaveBeenCalled()});
});
