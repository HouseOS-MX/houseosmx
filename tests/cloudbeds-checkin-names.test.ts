import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cloudbedsStaffDirectory, STAFF_NAME_UNAVAILABLE} from "@/server/cloudbeds-checkin-names";

const store = vi.hoisted(() => ({getSharedDocument: vi.fn(), saveSharedDocument: vi.fn()}));
vi.mock("@/server/house-store", () => store);
const property = "8335835769864192";
const when = "2026-12-29T13:00:00.000Z";
const checkIn = (reservationID: string, actorID: string | null, propertyID = property, actorType = "user") =>
  ({reservationID, actorID, actorType, propertyID, checkedInAt: when, receivedAt: when});
const staff = {userID: 456789, firstName: "Ana", lastName: "Díaz", userName: "login", email: "a@example.test"};
const envelope = {success: true, data: {[property]: [staff], "99": [{...staff, firstName: "Other"}]}};

describe("Cloudbeds property user directory", () => {
  it("uses only the requested property and prioritizes staff names over logins and email", () => {
    expect([...cloudbedsStaffDirectory(envelope, property)]).toEqual([["456789", "Ana Díaz"]]);
    expect(cloudbedsStaffDirectory(envelope, "111").size).toBe(0);
  });
  it("accepts string IDs, snake case, international names and single-property response formats", () => {
    const rows = [
      {user_id: "001234", first_name: " Renée ", last_name: "O’Neil"},
      {userId: "2", displayName: "Emilio Vargas"},
      {id: 3, userName: "Ana Peña"},
      {user_id: "9007199254740993", full_name: "林 安"},
      {id: "4", displayName: "staff@example.test", name: "Jules"},
    ];
    for (const data of [rows, {users: rows}, {results: rows}, {[property]: rows}]) {
      expect([...cloudbedsStaffDirectory({data}, property)]).toEqual([
        ["001234", "Renée O’Neil"], ["2", "Emilio Vargas"], ["3", "Ana Peña"], ["9007199254740993", "林 安"], ["4", "Jules"],
      ]);
    }
  });
  it("rejects foreign, ambiguous, unusable and unsafe IDs and labels", () => {
    const data = [
      {userID: 1, propertyID: "99", name: "Other House"},
      {userID: 7, propertyID_str: property, propertyID: "99", name: "Ambiguous House"},
      {id: 2, name: "Alex"}, {id: 2, name: "Another"}, {id: 2, name: "Alex"},
      {id: 3, name: "Cloudbeds user 3"}, {id: 4, username: "front.desk", email: "private@example.test"},
      {id: 5, name: "55555"}, {id: 6, displayName: "login@example.test"},
      {id: 9007199254740992, name: "Unsafe"}, {name: "No ID"}, null,
    ];
    expect(cloudbedsStaffDirectory({data}, property).size).toBe(0);
    expect(cloudbedsStaffDirectory({...envelope, success: false}, property).size).toBe(0);
    expect(cloudbedsStaffDirectory({data: {"99": [staff], users: [staff]}}, property).size).toBe(0);
  });
});

describe("Check-in attribution shared by DOB and country details", () => {
  const request = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("CLOUDBEDS_PROPERTY_ID", property);
    vi.stubEnv("CLOUDBEDS_API_KEY", "synthetic-only");
    vi.stubGlobal("fetch", request.mockReset());
    store.getSharedDocument.mockResolvedValue({state: {events: {
      A: checkIn("A", "456789"), B: checkIn("B", "456789"), C: checkIn("C", "111111"),
      D: checkIn("D", null, property, "system"), E: checkIn("E", "456789", "99"), F: checkIn("F", null),
    }}});
  });
  afterEach(() => {vi.unstubAllEnvs(); vi.unstubAllGlobals()});
  it("resolves retained events with a single cached read and never exposes provider IDs", async () => {
    const {getCloudbedsCheckInActors} = await import("@/server/cloudbeds-checkin-audit");
    request.mockResolvedValueOnce(Response.json(envelope));
    const result = await getCloudbedsCheckInActors(["A", "A", "B", "C", "D", "E", "F", "absent"]);
    expect(result.A).toMatchObject({actorName: "Ana Díaz", checkedInAt: when, attribution: "CAPTURED_USER"});
    expect(result.B.actorName).toBe("Ana Díaz");
    expect(result.C.actorName).toBe(STAFF_NAME_UNAVAILABLE);
    expect(result.D.actorName).toBe("Cloudbeds system");
    expect(result.E.attribution).toBe("HISTORY_NOT_CAPTURED");
    expect(result.F.actorName).toBe(STAFF_NAME_UNAVAILABLE);
    expect(result.absent.attribution).toBe("HISTORY_NOT_CAPTURED");
    expect(JSON.stringify(result)).not.toMatch(/456789|111111|login|@|Other/);
    expect((await getCloudbedsCheckInActors(["B"])).B.actorName).toBe("Ana Díaz");
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toBe("https://api.cloudbeds.com/api/v1.3/getUsers?property_ids=" + property);
    expect(request.mock.calls[0][1].method).toBeUndefined();
    expect(store.saveSharedDocument).not.toHaveBeenCalled();
  });
  it("does not fetch users for automation, missing history or another property", async () => {
    const {getCloudbedsCheckInActors} = await import("@/server/cloudbeds-checkin-audit");
    await getCloudbedsCheckInActors(["D", "E", "F", "absent"]);
    expect(request).not.toHaveBeenCalled();
  });
  it("keeps check-in evidence through provider errors and retries without caching failures", async () => {
    const {getCloudbedsCheckInActors} = await import("@/server/cloudbeds-checkin-audit");
    request.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce(Response.json({success: false}))
      .mockResolvedValueOnce(Response.json({data: {}})).mockResolvedValueOnce(Response.json(envelope));
    for (let i=0; i<3; i++) {
      expect((await getCloudbedsCheckInActors(["A"])).A).toMatchObject({
        checkedInAt: when, actorName: STAFF_NAME_UNAVAILABLE, attribution: "CAPTURED_USER",
      });
    }
    expect((await getCloudbedsCheckInActors(["A"])).A.actorName).toBe("Ana Díaz");
  });
});
