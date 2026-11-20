import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {cloudbedsOperationalRequest} from '@/server/cloudbeds-operational-request';
const args={propertyID:'8335835769864192',checkInTo:'2026-11-19',checkOutFrom:'2026-11-19',includeGuestsDetails:true,pageNumber:1,pageSize:100};
beforeEach(()=>{vi.stubEnv('CLOUDBEDS_API_KEY','SYNTHETIC-NOT-A-REAL-KEY');vi.stubGlobal('fetch',vi.fn())});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
it.each([429,500,503,401,403])('single-attempt %i makes exactly one fetch and returns only safe status metadata',async status=>{vi.mocked(fetch).mockResolvedValue(Response.json({private:'PRIVATE BODY'},{status}));let error:any;try{await cloudbedsOperationalRequest('getReservations',args,false,false,true)}catch(e){error=e;}expect(fetch).toHaveBeenCalledOnce();expect(error.httpStatus).toBe(status);expect(error.message).not.toMatch(/PRIVATE|SYNTHETIC/)});
it('successful single-attempt transport is one GET with no second request',async()=>{vi.mocked(fetch).mockResolvedValue(Response.json({success:true,data:[]}));expect(await cloudbedsOperationalRequest('getReservations',args,false,false,true)).toEqual({success:true,data:[]});expect(fetch).toHaveBeenCalledOnce();const [url,init]=vi.mocked(fetch).mock.calls[0];expect(String(url)).toContain('/getReservations?');expect(init?.method??'GET').toBe('GET')});
