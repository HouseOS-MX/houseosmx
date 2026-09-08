/** Compare persisted JSON values, ignoring object-key order but preserving array order.
 * PostgreSQL JSONB may reorder keys. Undefined optional properties remain omitted,
 * exactly as in the persisted JSON; no operational field is excluded.
 */
export function requirementJson(value:unknown):string|undefined{
 return JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);
}
