import { operatingDateFor } from "@/domain/operating-day";
import { isOperatingDate, mergeDay, validChanges, validFields, type DayView } from "@/domain/house-manager-day";
import { authorizeDataAccess } from "@/server/data-access";
import { getSharedDocumentRaw, saveSharedDocument } from "@/server/house-store";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });

async function read(date: string) {
  const scope = "house-manager-day:" + (process.env.CLOUDBEDS_PROPERTY_ID || "8335835769864192") + ":" + date;
  const doc = await getSharedDocumentRaw(scope);
  if (doc && !validFields(doc.state)) throw Error("Unreadable daily entry");
  const view: DayView = {
    fields: doc ? doc.state as DayView["fields"] : {},
    updatedAt: doc?.updatedAt ?? null, updatedBy: doc?.updatedBy ?? null,
  };
  return { view, scope, revision: doc?.revision ?? 0 };
}

export async function GET(request: Request) {
  const auth = await authorizeDataAccess(["HOUSE_MANAGER_DAILY"]);
  if ("response" in auth) return auth.response;
  const today = operatingDateFor();
  const date = new URL(request.url).searchParams.get("date") ?? today;
  if (!isOperatingDate(date) || date > today) return json({ error: "Select today or an earlier date." }, 400);
  try { return json({ ...(await read(date)).view, date, today }); }
  catch { return json({ error: "This day's saved entry could not be loaded." }, 503); }
}

export async function PUT(request: Request) {
  const auth = await authorizeDataAccess(["HOUSE_MANAGER_DAILY"]);
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const { date, changes } = body ?? {};
  if (!isOperatingDate(date) || date > operatingDateFor() || !validChanges(changes))
    return json({ error: "Check the selected date and entries before saving." }, 400);
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await read(date);
      const next = mergeDay(current.view.fields, changes);
      if (!next) return json({ error: "Another person changed the same entry.", current: current.view }, 409);
      if (changes.every(change => (current.view.fields[change.id] ?? "") === change.after)) return json(current.view);
      const result = await saveSharedDocument(current.scope, next, current.revision, auth.user.displayName);
      if (result.ok) return json({ fields: next, updatedBy: result.document.updatedBy, updatedAt: result.document.updatedAt });
    }
    return json({ error: "The day changed while saving. Try saving again." }, 409);
  } catch { return json({ error: "Save unconfirmed. Your edits are still in this tab. Try saving again." }, 503); }
}
