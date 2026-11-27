import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

describe("managed house-store resilience",()=>{
  it.each([true,false])("reads House date and revision together and falls back to full rollover only when required (%s)",async sameDay=>{
    const {operatingDateFor}=await import("@/domain/operating-day");
    const day=operatingDateFor();
    const reads:string[]=[];
    vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      expect(init?.method??"GET").toBe("GET");
      const url=decodeURIComponent(String(input));reads.push(url);
      if(url.includes("houseos_shared_documents?")){
        expect(url).toContain("field0:state_json->operatingDate");
        return Response.json([{scope:"house",revision:3,field0:sameDay?day:"2000-01-01",updated_at:"2026-09-25",updated_by:"system"}]);
      }
      expect(url).toContain("houseos_get_operational_house");
      return Response.json({scope:"house",revision:4,state:{operatingDate:day},updatedAt:"2026-09-26",updatedBy:"system"});
    }));
    const {getSharedDocumentMetadata}=await import("@/server/house-store");
    const result=await getSharedDocumentMetadata("house");
    expect(result).toEqual({scope:"house",revision:sameDay?3:4,updatedAt:sameDay?"2026-09-25":"2026-09-26",updatedBy:"system"});
    expect(reads).toHaveLength(sameDay?1:2);
  });
  beforeEach(()=>{vi.resetModules();vi.stubEnv("SUPABASE_URL","https://synthetic.supabase.co");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic");vi.stubEnv("HOUSEOS_REQUIRE_MANAGED_DB","true");});
  afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
  it("coalesces concurrent reads and validates the active user in one joined session query",async()=>{let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve});const fetchMock=vi.fn(async()=>{await barrier;return Response.json([{expires_at:"2099-01-01T00:00:00.000Z",user:{id:"user-1",user_code:"01",display_name:"Mario",role:"Owner",pin_salt:"salt",pin_hash:"hash",active:true,created_at:"2026-09-01T00:00:00.000Z"}}])});vi.stubGlobal("fetch",fetchMock);const {sessionUser}=await import("@/server/house-store");const reads=Array.from({length:20},()=>sessionUser("same-token"));await Promise.resolve();expect(fetchMock).toHaveBeenCalledTimes(1);release();const users=await Promise.all(reads);expect(fetchMock).toHaveBeenCalledTimes(1);expect(users.every(user=>user?.id==="user-1")).toBe(true);expect(String(fetchMock.mock.calls[0][0])).toContain("houseos_sessions?select=");expect(String(fetchMock.mock.calls[0][0])).toContain("houseos_sessions_user_id_fkey");});
  it("aborts an unresponsive provider at the eight-second bound without retrying",async()=>{vi.useFakeTimers();vi.spyOn(console,"error").mockImplementation(()=>{});const fetchMock=vi.fn((_input:string|URL|Request,init?:RequestInit)=>new Promise<Response>((_resolve,reject)=>init?.signal?.addEventListener("abort",()=>reject(new DOMException("aborted","AbortError")),{once:true})));vi.stubGlobal("fetch",fetchMock);const {sessionUser}=await import("@/server/house-store");const result=sessionUser("timeout-token"),assertion=expect(result).rejects.toMatchObject({code:"SUPABASE_TIMEOUT",status:504,durationMs:8_000});await vi.advanceTimersByTimeAsync(8_000);await assertion;expect(fetchMock).toHaveBeenCalledTimes(1);});
  it("does not retry a permanent managed-storage query error",async()=>{const fetchMock=vi.fn(async()=>Response.json({message:"bad predicate"},{status:400}));vi.stubGlobal("fetch",fetchMock);const {getSharedDocument}=await import("@/server/house-store");await expect(getSharedDocument("tools")).rejects.toThrow("bad predicate");expect(fetchMock).toHaveBeenCalledTimes(1);});
  it("coalesces identical shared-document reads that overlap",async()=>{let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve});const fetchMock=vi.fn(async()=>{await barrier;return Response.json([{scope:"finance",revision:3,state_json:{ok:true},updated_at:"2026-09-24T18:00:00.000Z",updated_by:"SYSTEM"}])});vi.stubGlobal("fetch",fetchMock);const {getSharedDocument}=await import("@/server/house-store");const reads=Array.from({length:12},()=>getSharedDocument("finance"));await Promise.resolve();expect(fetchMock).toHaveBeenCalledTimes(1);release();const docs=await Promise.all(reads);expect(fetchMock).toHaveBeenCalledTimes(1);expect(docs.every(doc=>doc?.revision===3)).toBe(true);});
  it("reads shared revision metadata without transferring canonical state_json",async()=>{const fetchMock=vi.fn(async()=>Response.json([{scope:"tools",revision:241,updated_at:"2026-09-25T09:00:00.000Z",updated_by:"Mario"}]));vi.stubGlobal("fetch",fetchMock);const {getSharedDocumentMetadata}=await import("@/server/house-store");await expect(getSharedDocumentMetadata("tools")).resolves.toEqual({scope:"tools",revision:241,updatedAt:"2026-09-25T09:00:00.000Z",updatedBy:"Mario"});const url=String(fetchMock.mock.calls[0][0]);expect(url).toContain("select=scope,revision,updated_at,updated_by");expect(url).not.toContain("state_json");});
  it("returns the same projected Tools state after a save that a fresh read would return",async()=>{
    const raw={scheduleAssignments:[],schedulePublications:{},standards:[],checklists:[]};
    const document={scope:"tools",revision:8,state:raw,updatedAt:"2026-09-21T18:00:00.000Z",updatedBy:"Synthetic GM"};
    vi.stubGlobal("fetch",vi.fn(async(input:string|URL|Request)=>String(input).includes('/rpc/')?Response.json({ok:true,document}):Response.json([{scope:'tools',revision:7,state_json:raw,updated_at:document.updatedAt,updated_by:'SYSTEM · fixture'}])));
    const {saveSharedDocument}=await import("@/server/house-store");
    const saved=await saveSharedDocument("tools",raw,7,"Synthetic GM");
    expect(saved.ok).toBe(true);
    if(!saved.ok)return;
    expect(saved.document.state).toMatchObject({scheduleAssignments:[],schedulePublications:{}});
    expect((saved.document.state as {standards:unknown[]}).standards.length).toBeGreaterThan(0);
    expect((saved.document.state as {checklists:unknown[]}).checklists.length).toBeGreaterThan(0);
  });
});
