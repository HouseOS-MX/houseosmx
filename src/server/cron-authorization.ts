import {timingSafeEqual} from "node:crypto";

/** Schedule headers describe a job; only the configured bearer authenticates it. */
export function isAuthorizedCron(request:Request){
 const secret=process.env.CRON_SECRET?.trim();
 if(!secret)return false;
 const actual=Buffer.from(request.headers.get("authorization")||"");
 const expected=Buffer.from(`Bearer ${secret}`);
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
