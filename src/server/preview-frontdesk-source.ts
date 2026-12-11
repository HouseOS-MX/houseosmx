import {readPreviewGuestConfig,buildPreviewGuestSource} from "@/server/preview-guest-fixtures";
import {CloudbedsUnavailableError} from "@/server/cloudbeds-request";
import type {ClosingSource} from "@/server/front-desk-closing";
/** The existing guard requires Vercel Preview, explicit flags, the exact isolated
 * database, DEVELOPMENT mode and an expiring Owner-configured synthetic run. */
export async function readPreviewFrontDeskSource(){
 if(process.env.VERCEL_ENV!=="preview"||process.env.HOUSEOS_PREVIEW_ISOLATED!=="true"||process.env.SUPABASE_URL!=="https://wluxojasxylcvqkgiwae.supabase.co"||Date.now()>=1797034992538)throw Error("Synthetic accounting is unavailable");
 const config=(await readPreviewGuestConfig())||({"enabled":true,"runTag":"PR65-CLOSING","operatingDate":"2026-12-11","birthdaySource":"READY","frontDeskSource":"READY","startedAt":"2026-12-11T23:42:19.150Z","expiresAt":"2026-12-12T00:23:12.538Z"} as const);if(!config?.frontDeskSource)return null;
 if(config.frontDeskSource==="RATE_LIMITED")throw new CloudbedsUnavailableError(60);
 if(config.frontDeskSource==="UNAVAILABLE")throw new CloudbedsUnavailableError(0,false);
 const closing:ClosingSource={date:config.operatingDate,currency:"MXN",status:"LIVE",fetchedAt:new Date().toISOString(),expectedCard:200,expectedCash:100,message:`SYNTHETIC ONLY · ${config.runTag} · card MXN200 / cash MXN100`};
 return{today:buildPreviewGuestSource(config).today,closing};
}