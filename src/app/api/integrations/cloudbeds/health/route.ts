import {authorizeDataAccess} from '@/server/data-access';
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLOUDBEDS_GET_HOTELS_URL = "https://api.cloudbeds.com/api/v1.3/getHotels?pageSize=20";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function hotelList(payload: unknown): JsonRecord[] {
  if (Array.isArray(payload)) return payload.filter(Boolean) as JsonRecord[];

  const root = asRecord(payload);
  if (!root) return [];

  if (Array.isArray(root.data)) return root.data.filter(Boolean) as JsonRecord[];
  if (Array.isArray(root.hotels)) return root.hotels.filter(Boolean) as JsonRecord[];

  const data = asRecord(root.data);
  if (data && Array.isArray(data.hotels)) {
    return data.hotels.filter(Boolean) as JsonRecord[];
  }

  return [];
}

function firstString(record: JsonRecord | null, keys: string[]): string | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

export async function GET() {
 const auth=await authorizeDataAccess(['INTEGRATION_HEALTH_VIEW']);if('response' in auth)return auth.response;
  const apiKey = (process.env.CLOUDBEDS_API_KEY || "").trim();

  if (!apiKey) {
    return Response.json(
      {
        ok: false,
        cloudbeds: "not_configured",
        error: "CLOUDBEDS_API_KEY is not configured for this deployment.",
      },
      { status: 503 },
    );
  }

  try {
    const response = await fetch(CLOUDBEDS_GET_HOTELS_URL, {
      method: "GET",
      cache: "no-store",
      headers: {
        accept: "application/json",
        "x-api-key": apiKey,
      },
    });

    const text = await response.text();
    let payload: unknown = null;

    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      return Response.json(
        {
          ok: false,
          cloudbeds: "error",
          upstreamStatus: response.status,
          error: "Cloudbeds provider unavailable.",
        },
        { status: 503 },
      );
    }

    const hotels = hotelList(payload);
    const firstHotel = hotels.find(hotel=>firstString(hotel,["propertyID","propertyId","id"])===(process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192')) ?? null;
    if(!firstHotel)return Response.json({ok:false,cloudbeds:'unavailable',error:'Configured property connectivity could not be confirmed.'},{status:503,headers:{'cache-control':'no-store'}});
    const property = firstString(firstHotel, ["propertyName", "name", "hotelName"]);
    const propertyID = firstString(firstHotel, ["propertyID", "propertyId", "id"]);

    return Response.json(
      {
        ok: true,
        cloudbeds: "connected",
        property,
        propertyID,
        accessibleProperties: hotels.length,
        deployment: process.env.VERCEL_ENV || process.env.NODE_ENV || "unknown",
      },
      {
        status: 200,
        headers: { "cache-control": "no-store" },
      },
    );
  } catch (error) {
    return Response.json(
      {
        ok: false,
        cloudbeds: "unreachable",
        error:"Cloudbeds provider unavailable.",
      },
      { status: 503 },
    );
  }
}
