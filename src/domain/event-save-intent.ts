/** Stable JSON is shared by the original browser command and its server receipt. */
export function eventSaveIntentText(value:unknown):string{
 const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([key,item])=>item!==undefined&&key!=='requestId').sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):v;
 return JSON.stringify(canonical(value));
}
export const eventSaveRequestId=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export async function browserEventSaveHash(value:unknown){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(eventSaveIntentText(value)));return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');}
