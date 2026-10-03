import {describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({population:vi.fn(),controls:vi.fn(),save:vi.fn(),reconcile:vi.fn()}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>({data:{date:'2026-10-03',asOf:'2026-10-03T14:00:00Z',property:{id:'8335835769864192'},arrivals:[],departures:[],inHouse:[],housekeeping:[],counts:{housekeepingAvailable:true}},sync:{freshness:'LIVE'}})}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>null,saveSharedDocument:mocks.save}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:async()=>({version:1,assignments:{},moves:[]}),reconcileCloudbedsRoomMoves:mocks.reconcile}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:mocks.population}));
vi.mock('@/server/control-engine',()=>({getRetainedControlQueue:mocks.controls}));
vi.mock('@/server/three-s-read',()=>({getThreeSOverview:async()=>({signals:[]})}));
import {readDailyBriefSources} from '@/server/daily-brief-source-read';
describe('Brief read-only source boundary',()=>{
 it('injects the same canonical queue into demand and retained control without room-move or Requirement reconciliation',async()=>{
  const population={current:[],queue:null,controls:{}};mocks.population.mockImplementation(async(input)=>({...population,queue:input.queue}));mocks.controls.mockResolvedValue({items:[]});
  const read=await readDailyBriefSources();
  expect(mocks.population).toHaveBeenCalledWith({today:expect.objectContaining({data:expect.objectContaining({date:'2026-10-03'})}),queue:read.queue});
  expect(mocks.controls).toHaveBeenCalledWith({population:{...population,queue:read.queue}});
  expect(read.queue.date).toBe('2026-10-03');expect(mocks.reconcile).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();
 });
});
