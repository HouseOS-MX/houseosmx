import { authorizeDataAccess } from '@/server/data-access';
import { hasPropertyAccess } from '@/config/access/permissions';
import { TURNOVER_TRAINING_PROPERTY } from '@/domain/turnover-training';
import { readTurnoverRoomMap } from '@/server/turnover-room-map';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET() {
    const auth = await authorizeDataAccess(['HOUSE_MAP_VIEW', 'LIVING_HOUSE_VIEW', 'FRONT_DESK_VIEW']);
    if ('response' in auth)
        return auth.response;
    if (!hasPropertyAccess(auth.profile, TURNOVER_TRAINING_PROPERTY))
        return new Response(null, { status: 403 });
    try {
        return Response.json(await readTurnoverRoomMap(), { headers: { 'cache-control': 'no-store' } });
    }
    catch {
        return Response.json({ ok: false, error: 'Current physical occupancy and verified readiness are unavailable.' }, { status: 503, headers: { 'cache-control': 'no-store' } });
    }
}
