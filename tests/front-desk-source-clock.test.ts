import {afterEach,describe,it,expect,vi} from 'vitest';
vi.mock('@/server/preview-frontdesk-source',()=>({readPreviewFrontDeskSource:async()=>null}));
const mocks=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('@/server/cloudbeds-request',()=>({cloudbedsFetch:mocks.fetch,cloudbedsMalformedResponse:(s:string)=>new Error(s)}));
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.resetModules();mocks.fetch.mockReset();});
describe('dedicated arrival source confirmation clock',()=>{
 it('retains the original read clock on cache hit, then reads once after expiry',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-25T12:59:30Z'));vi.stubEnv('CLOUDBEDS_API_KEY','SYNTHETIC');
  mocks.fetch.mockResolvedValue(new Response(JSON.stringify({data:[{reservationID:'SYNTHETIC',status:'confirmed',startDate:'2026-11-24',endDate:'2026-11-25'}]}),{status:200}));
  const {getCloudbedsFrontDeskArrivalWindow:read}=await import('@/server/cloudbeds-front-desk-source');const first=await read(7);
  vi.setSystemTime(new Date('2026-11-25T13:00:10Z'));const cached=await read(7);expect(cached.asOf).toBe(first.asOf);expect(mocks.fetch).toHaveBeenCalledTimes(1);
  mocks.fetch.mockResolvedValue(new Response(JSON.stringify({data:[]}),{status:200}));vi.setSystemTime(new Date('2026-11-25T13:00:31Z'));const fresh=await read(7);expect(fresh.asOf).toBe('2026-11-25T13:00:31.000Z');expect(mocks.fetch).toHaveBeenCalledTimes(2);
  const url=new URL(mocks.fetch.mock.calls[0][0]);expect(url.searchParams.get('pageSize')).toBe('100');expect(url.searchParams.get('datesQueryMode')).toBe('rooms');
 });
 it('does not stamp a failed provider read as a new confirmation',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-25T13:00:00Z'));vi.stubEnv('CLOUDBEDS_API_KEY','SYNTHETIC');mocks.fetch.mockResolvedValue(new Response(JSON.stringify({data:[]}),{status:200}));
  const {getCloudbedsFrontDeskArrivalWindow:read}=await import('@/server/cloudbeds-front-desk-source');expect((await read(7)).asOf).toBe('2026-11-25T13:00:00.000Z');vi.setSystemTime(new Date('2026-11-25T13:01:01Z'));mocks.fetch.mockRejectedValue(new Error('Synthetic failure'));await expect(read(7)).rejects.toThrow('Synthetic failure');expect(mocks.fetch).toHaveBeenCalledTimes(2);
 });
});
