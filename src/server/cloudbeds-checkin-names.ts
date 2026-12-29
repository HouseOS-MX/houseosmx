// Check-in reports share one display policy. Keep logins, IDs and emails out
// of guest detail, including older "Cloudbeds user 123" placeholders.
export const STAFF_NAME_UNAVAILABLE = "Staff name unavailable";

export function staffName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/gu, " ");
  if (!/\p{L}/u.test(name) || /[@\d<>\/\\_]/u.test(name) ||
      /^cloudbeds (user|system)\b/i.test(name) || /^(unknown|n\/a|null|undefined)$/i.test(name)) return null;
  return name;
}

type Row = Record<string, unknown>;
function object(value: unknown): Row | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : null;
}

function identifier(value: unknown) {
  if (typeof value === "string") return value.trim();
  return Number.isSafeInteger(value) ? String(value) : "";
}

function directoryName(row: Row) {
  const part = (...keys: string[]) => keys.map(key => staffName(row[key])).find(Boolean);
  const first = part("firstName", "userFirstName", "first_name", "user_first_name");
  const last = part("lastName", "userLastName", "last_name", "user_last_name");
  if (first && last) return first + " " + last;
  const display = part("fullName", "full_name", "userFullName", "user_full_name", "displayName", "display_name", "name");
  if (display) return display;
  // Some older responses put a formatted full name in the username field.
  const legacy = part("userName", "user_name", "username");
  return legacy?.includes(" ") ? legacy : first || last;
}

export function cloudbedsStaffDirectory(payload: unknown, propertyID: string) {
  const names = new Map<string, string>();
  const root = object(payload);
  if (!root || (root.success !== undefined && root.success !== true)) return names;
  const data = object(root.data);
  // Cloudbeds v1.3 getUsers returns data[propertyID]. Never flatten a group
  // account across properties. Retain the former single-property formats.
  const rows = Array.isArray(root.data) ? root.data
    : data && Object.keys(data).some(key => /^\d+$/.test(key)) ? data[propertyID]
    : data?.users ?? data?.results;
  if (!Array.isArray(rows)) return names;
  const ambiguous = new Set<string>();
  for (const item of rows) {
    const row = object(item);
    if (!row) continue;
    const properties = [row.propertyID_str, row.propertyId_str, row.propertyID, row.propertyId, row.property_id];
    if (properties.some(value => value != null && identifier(value) !== propertyID)) continue;
    const id = identifier(row.userID_str ?? row.userID ?? row.userId ?? row.user_id ?? row.id);
    if (!id || ambiguous.has(id)) continue;
    const name = directoryName(row);
    if (!name || name === id) continue;
    if (names.has(id) && names.get(id) !== name) {
      names.delete(id);
      ambiguous.add(id);
    } else names.set(id, name);
  }
  return names;
}
