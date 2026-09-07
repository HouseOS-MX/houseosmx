import {describe,expect,it} from "vitest";
import {masterAccessProfile,type AccessProfile} from "@/config/access/permissions";
import {sharedWriteBoundaryError} from "@/server/shared-write-boundary";
import {authorizeToolsWrite} from "@/server/tools-write-policy";
import {sharedCacheKey,sharedFailureStatus,isServerOwnedSharedScope} from "@/domain/shared-client-boundary";
import {validateEvidenceMedia,evidenceResponseHeaders} from "@/domain/evidence-media";
const owner=masterAccessProfile;
const observer:AccessProfile={...owner,permissions:["TOOLS_SCHEDULE","USER_VIEW"]};
describe("AV-002/004/005 protected snapshots and evidence",()=>{
 for(const field of ["tasks","guestCases","handovers","developmentTaskArchive"]){it(`cannot delete ${field} even through an Owner snapshot`,()=>expect(sharedWriteBoundaryError("house",{[field]:[{id:"retained"}]},{[field]:[]})).not.toBeNull());}
 for(const scope of ["access","control","guest-moments","housekeeping-2026-09-05","frontdesk-late-checkout-2026-09-05"]){it(`protects metadata as well as status in ${scope}`,()=>expect(sharedWriteBoundaryError(scope,{id:"x",actor:"A"},{id:"x",actor:"B"})).not.toBeNull());}
 it("omission of protected fields is a partial update, not deletion",()=>expect(sharedWriteBoundaryError("house",{tasks:[{id:"x"}]},{rooms:{}})).toBeNull());
 it("does not give a schedule page reader authority over Standards",()=>expect(authorizeToolsWrite({standards:[]},{standards:[{id:"new",status:"PUBLISHED"}]},observer)).not.toBeNull());
 it("published Standard content cannot be silently rewritten even by Owner",()=>expect(authorizeToolsWrite({standards:[{id:"x",status:"PUBLISHED",version:1,title:"Original"}]},{standards:[{id:"x",status:"PUBLISHED",version:1,title:"Changed"}]},owner)).toMatch(/immutable/));
 it("does not create a pre-verified Maintenance ticket",()=>expect(authorizeToolsWrite({maintenanceTickets:[]},{maintenanceTickets:[{id:"x",status:"VERIFIED"}]},owner)).not.toBeNull());
 it("generic Tools writes cannot rebind a person",()=>expect(authorizeToolsWrite({people:[{id:"p",authUserId:"a"}]},{people:[{id:"p",authUserId:"b"}]},owner)).not.toBeNull());
 it("distinguishes denied writes from offline status",()=>{expect(sharedFailureStatus(403)).toBe("ERROR");expect(sharedFailureStatus(409)).toBe("CONFLICT");expect(sharedFailureStatus(503)).toBe("OFFLINE");});
 it("isolates cache namespaces across users and scopes",()=>{expect(sharedCacheKey("house","A","x")).not.toBe(sharedCacheKey("house","B","x"));expect(sharedCacheKey("house","A","x")).not.toBe(sharedCacheKey("house","A","y"));});
 it("identifies server-owned work scopes",()=>expect(isServerOwnedSharedScope("housekeeping-2026-09-05")).toBe(true));
 it("refuses active SVG passed as a PNG",()=>expect(()=>validateEvidenceMedia(Buffer.from('<svg onload="alert(1)"></svg>'),"image/png")).toThrow());
 it("refuses HTML even if a browser claims an image MIME type",()=>expect(()=>validateEvidenceMedia(Buffer.from('<html><script>alert(1)</script></html>'),"image/jpeg")).toThrow());
 it("returns sandboxed no-sniff private response headers",()=>{const headers=evidenceResponseHeaders("application/octet-stream","x.html");expect(headers["x-content-type-options"]).toBe("nosniff");expect(headers["content-disposition"]).toContain("attachment");expect(headers["content-security-policy"]).toContain("sandbox");expect(headers["cache-control"]).toContain("no-store");});
});
