import {getSharedDocument} from '@/server/house-store';
import {createRosterDiagnostic} from '@/server/isolated-roster-diagnostic';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=20;
export const POST=createRosterDiagnostic({env:process.env,request:fetch,readLease:()=>getSharedDocument('refresh-lease-live-active:8335835769864192:CLOUDBEDS')});
