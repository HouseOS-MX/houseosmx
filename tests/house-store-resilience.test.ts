import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

describe("managed house-store resilience",()=>{
  beforeEach(()=>{vi.resetModules();vi.stubEnv("SUPABASE_URL","https://synthetic.supabase.co");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic");vi.stubEnv("HOUSEOS_REQUIRE_MANAGED_DB","true");});
  afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
  it("coalesces concurrent reads and validates the active user in one joined session query",async()=>{let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve});const fetchMock=vi.fn(async()=>{await barrier;return Response.json([{expires_at:"2099-01-01T00:00:00.000Z",user:{id:"user-1",user_code:"01",display_name:"Mario",role:"Owner",pin_salt:"salt",pin_hash:"hash",active:true,created_at:"2026-09-01T00:00:00.000Z"}}])});vi.stubGlobal("fetch",fetchMock);const {sessionUser}=await import("@/server/house-store");const reads=Array.from({length:20},()=>sessionUser("same-token"));await Promise.resolve();expect(fetchMock).toHaveBeenCalledTimes(1);release();const users=await Promise.all(reads);expect(fetchMock).toHaveBeenCalledTimes(1);expect(users.every(user=>user?.id==="user-1")).toBe(true);expect(String(fetchMock.mock.calls[0][0])).toContain("houseos_sessions?select=");expect(String(fetchMock.mock.calls[0][0])).toContain("houseos_sessions_user_id_fkey");});
  it("aborts an unresponsive provider at the eight-second bound without retrying",async()=>{vi.useFakeTimers();vi.spyOn(console,"error").mockImplementation(()=>{});const fetchMock=vi.fn((_input:string|URL|Request,init?:RequestInit)=>new Promise<Response>((_resolve,reject)=>init?.signal?.addEventListener("abort",()=>reject(new DOMException("aborted","AbortError")),{once:true})));vi.stubGlobal("fetch",fetchMock);const {sessionUser}=await import("@/server/house-store");const result=sessionUser("timeout-token"),assertion=expect(result).rejects.toMatchObject({code:"SUPABASE_TIMEOUT",status:504,durationMs:8_000});await vi.advanceTimersByTimeAsync(8_000);await assertion;expect(fetchMock).toHaveBeenCalledTimes(1);});
  it("does not retry a permanent managed-storage query error",async()=>{const fetchMock=vi.fn(async()=>Response.json({message:"bad predicate"},{status:400}));vi.stubGlobal("fetch",fetchMock);const {getSharedDocument}=await import("@/server/house-store");await expect(getSharedDocument("tools")).rejects.toThrow("bad predicate");expect(fetchMock).toHaveBeenCalledTimes(1);});
  it("coalesces identical shared-document reads that overlap",async()=>{let release!:()=>void;const barrier=new Promise<void>(resolve=>{release=resolve});const fetchMock=vi.fn(async()=>{await barrier;return Response.json([{scope:"finance",revision:3,state_json:{ok:true},updated_at:"2026-09-24T18:00:00.000Z",updated_by:"SYSTEM"}])});vi.stubGlobal("fetch",fetchMock);const {getSharedDocument}=await import("@/server/house-store");const reads=Array.from({length:12},()=>getSharedDocument("finance"));await Promise.resolve();expect(fetchMock).toHaveBeenCalledTimes(1);release();const docs=await Promise.all(reads);expect(fetchMock).toHaveBeenCalledTimes(1);expect(docs.every(doc=>doc?.revision===3)).toBe(true);});
  it("returns the same projected Tools state after a save that a fresh read would return",async()=>{
    const raw={scheduleAssignments:[],schedulePublications:{},standards:[],checklists:[]};
    const document={scope:"tools",revision:8,state:raw,updatedAt:"2026-09-21T18:00:00.000Z",updatedBy:"Synthetic GM"};
    vi.stubGlobal("fetch",vi.fn(async()=>Response.json({ok:true,document})));
    const {saveSharedDocument}=await import("@/server/house-store");
    const saved=await saveSharedDocument("tools",raw,7,"Synthetic GM");
    expect(saved.ok).toBe(true);
    if(!saved.ok)return;
    expect(saved.document.state).toMatchObject({scheduleAssignments:[],schedulePublications:{}});
    expect((saved.document.state as {standards:unknown[]}).standards.length).toBeGreaterThan(0);
    expect((saved.document.state as {checklists:unknown[]}).checklists.length).toBeGreaterThan(0);
  });
});
