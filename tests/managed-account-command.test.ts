import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {scryptSync} from "node:crypto";
import {authenticateSession,commitUserUpdate} from "@/server/house-store";
const user={id:"00000000-0000-0000-0000-000000000091",userCode:"91",displayName:"Synthetic Owner",role:"Owner",active:true,createdAt:"2026-09-15T00:00:00Z"};
const row={id:user.id,user_code:user.userCode,display_name:user.displayName,role:user.role,active:true,created_at:user.createdAt,pin_salt:"synthetic-salt",pin_hash:scryptSync("4821","synthetic-salt",32).toString("hex")};
let request:ReturnType<typeof vi.fn>;
beforeEach(()=>{vi.stubEnv("SUPABASE_URL","https://synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","SYNTHETIC-NON-CREDENTIAL");vi.spyOn(console,"error").mockImplementation(()=>{});request=vi.fn(async()=>Response.json([row]));vi.stubGlobal("fetch",request);});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});
describe("managed credential and account transaction protocol",()=>{
 it("uses the verified-session RPC and returns only public identity",async()=>{request.mockResolvedValueOnce(Response.json([row])).mockResolvedValueOnce(Response.json({ok:true,user}));const result=await authenticateSession("91","4821");expect(result?.user).toEqual(user);expect(result?.session.token).toBeTruthy();expect(request.mock.calls[1][0]).toContain("rpc/houseos_create_verified_session_v2");const body=JSON.parse(request.mock.calls[1][1].body);expect(body.p_expected_pin_hash).toBe(row.pin_hash);expect(body.p_token_hash).not.toBe(result?.session.token);expect(JSON.stringify(result)).not.toContain(row.pin_hash);});
 it("refuses credentials invalidated between verification and session creation",async()=>{request.mockResolvedValueOnce(Response.json([row])).mockResolvedValueOnce(Response.json({ok:false}));expect(await authenticateSession("91","4821")).toBeNull();expect(request).toHaveBeenCalledTimes(2);});
 it("does not submit a session for an invalid PIN",async()=>{expect(await authenticateSession("91","0000")).toBeNull();expect(request).toHaveBeenCalledOnce();});
 it("does not replay a failed account mutation",async()=>{request.mockResolvedValue(Response.json({message:"synthetic provider unavailable"},{status:522}));await expect(commitUserUpdate({users:[user],accessRevision:1,toolsRevision:2,actorId:user.id,actorName:user.displayName,userId:user.id,profile:{displayName:"Synthetic Updated"}})).rejects.toMatchObject({code:"SUPABASE_ORIGIN_UNAVAILABLE"});expect(request).toHaveBeenCalledOnce();expect(request.mock.calls[0][0]).toContain("rpc/houseos_commit_user_update_v1");});
});
