import { authorizeDataAccess } from '@/server/data-access';
import { hasPermission, hasPropertyAccess } from '@/config/access/permissions';
import { withHumanAttribution } from '@/server/human-attribution-context';
import { readTurnoverTrainingPolicy, changeTurnoverTrainingPolicy } from '@/server/turnover-training';
import { TURNOVER_TRAINING_PROPERTY } from '@/domain/turnover-training';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'cache-control': 'no-store' };
export async function GET() {
    const auth = await authorizeDataAccess(['FRONT_DESK_VIEW', 'HOUSEKEEPING_VIEW', 'HOUSE_MAP_VIEW', 'SYSTEM_CONFIG_EDIT']);
    if ('response' in auth)
        return auth.response;
    if (!hasPropertyAccess(auth.profile, TURNOVER_TRAINING_PROPERTY))
        return new Response(null, { status: 403 });
    return Response.json({ ok: true, policy: await readTurnoverTrainingPolicy() }, { headers });
}
async function put(request: Request) {
    const auth = await authorizeDataAccess(['SYSTEM_CONFIG_EDIT']);
    if ('response' in auth)
        return auth.response;
    if (!hasPermission(auth.profile, 'SYSTEM_CONFIG_EDIT') || !hasPropertyAccess(auth.profile, TURNOVER_TRAINING_PROPERTY))
        return new Response(null, { status: 403 });
    const body = await request.json().catch(() => null);
    if (!body || typeof body.enabled !== 'boolean' || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0 ||
        typeof body.reason !== 'string' || !body.reason.trim() || body.reason.length > 500)
        return Response.json({ ok: false, error: 'Choose a mode, provide a reason and the current revision.' }, { status: 400, headers });
    try {
        const result = await changeTurnoverTrainingPolicy({ enabled: body.enabled, expectedRevision: body.expectedRevision, reason: body.reason, actor: auth.user.displayName });
        return Response.json(result.ok ? result : { ...result, error: 'Training mode changed elsewhere. Review the current setting.' }, { status: result.ok ? 200 : 409, headers });
    }
    catch {
        return Response.json({ ok: false, error: 'Training mode could not be confirmed. Your current workflow has not been claimed as changed.' }, { status: 503, headers });
    }
}
export const PUT = withHumanAttribution(put);
