import {createHmac} from "node:crypto";
import {isIP} from "node:net";

export type LoginBudget = {allowed:boolean;retryAfterSeconds:number};
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_SOURCE_LIMIT = 30;
export const LOGIN_PAIR_LIMIT = 5;

/** Trust only Vercel's overwritten origin header; arbitrary forwarded headers are ignored locally. */
export function loginSource(request:Request):string {
  if (!process.env.VERCEL) {
    if (process.env.HOUSEOS_REQUIRE_MANAGED_DB === "true") throw new Error("Trusted login origin is unavailable.");
    return "local";
  }
  const address = request.headers.get("x-vercel-forwarded-for")?.trim() || "";
  const family = isIP(address);
  if (!family) throw new Error("Trusted login origin is unavailable.");
  if (family === 4) return address;
  // Pool equivalent IPv6 spellings and /64 host suffixes into one network budget.
  let normalized = address.toLowerCase();
  if (normalized.includes(".")) {
    const split = normalized.lastIndexOf(":");
    const bytes = normalized.slice(split + 1).split(".").map(Number);
    normalized = normalized.slice(0, split + 1) + ((bytes[0] << 8) | bytes[1]).toString(16) + ":" + ((bytes[2] << 8) | bytes[3]).toString(16);
  }
  const halves = normalized.split("::"), left = halves[0] ? halves[0].split(":") : [], right = halves[1] ? halves[1].split(":") : [];
  const words = halves.length === 2 ? [...left, ...Array(8-left.length-right.length).fill("0"), ...right] : left;
  const values = words.map(word => parseInt(word,16));
  if (values.slice(0,5).every(value=>value===0) && values[5]===65535) return [values[6]>>8,values[6]&255,values[7]>>8,values[7]&255].join(".");
  return values.slice(0,4).map(value=>value.toString(16).padStart(4,"0")).join(":")+"::/64";
}

export function loginBucketKeys(source:string,userCode:string,serverKey:string) {
  if (!serverKey) throw new Error("Login protection unavailable.");
  const digest=(value:string)=>createHmac("sha256",serverKey).update(`houseos-login-v1:${value}`).digest("hex");
  return {sourceKey:digest(source),pairKey:digest(`${source}:${userCode}`)};
}
