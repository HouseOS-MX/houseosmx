'use client';
import { useAccessSession } from '@/components/AccessGate';
import { hasPermission, hasPropertyAccess } from '@/config/access/permissions';
import { clientSecurityIdentity } from './client-security-context';
import { useOverviewSource } from './use-overview-source';
import { useTurnoverTrainingClock } from './use-turnover-training-clock';
import { displayRoomMap } from '@/domain/overview-room-map';
import { displayCanonicalMapUnit, type TurnoverRoomMapSnapshot } from '@/domain/turnover-unit-map';
import { TURNOVER_TRAINING_PROPERTY } from '@/domain/turnover-training';
import {useRoomMapChanges} from './use-room-map-changes';
import {useRoomMapVerificationRecovery} from './use-room-map-verification-recovery';
export function useTurnoverRoomMap(requested = true) {
    const { profile, user, verification } = useAccessSession(), now = useTurnoverTrainingClock();
    const enabled = requested && verification === 'AUTHENTICATED' && Boolean(profile && hasPropertyAccess(profile, TURNOVER_TRAINING_PROPERTY) && (['HOUSE_MAP_VIEW', 'LIVING_HOUSE_VIEW', 'FRONT_DESK_VIEW'] as const).some(permission => hasPermission(profile, permission)));
    const source = useOverviewSource<TurnoverRoomMapSnapshot>({ key: 'canonical-turnover-room-map', url: '/api/housekeeping/room-map', refreshMs: 60000, enabled, accessScope: clientSecurityIdentity(user, profile) });
    const value = enabled && source.value?.propertyId === TURNOVER_TRAINING_PROPERTY ? source.value : undefined;
    const changeAccess=Boolean(profile&&(hasPermission(profile,'HOUSEKEEPING_VIEW')||hasPermission(profile,'FRONT_DESK_VIEW')&&hasPermission(profile,'BED_READY_VERIFY')));
    useRoomMapChanges({enabled:enabled&&changeAccess,identity:clientSecurityIdentity(user,profile),date:value?.date,revision:value?.workRevision,loading:source.loading,refresh:source.refresh});
    useRoomMapVerificationRecovery({identity:clientSecurityIdentity(user,profile),date:value?.date,revision:value?.workRevision,asOf:value?.asOf,pending:enabled&&value?.verificationPending===true,current:enabled&&value?.current===true&&source.state==='CURRENT',loading:source.loading,refresh:source.refresh});
    const section = value ? { state: source.state, asOf: value.asOf, data: value.rooms } : undefined;
    return { source,inventory:value?.inventory && source.state!=='CURRENT'?{...value.inventory,current:false}:value?.inventory, rows: displayRoomMap(section, now), units: value?.units.map(unit => displayCanonicalMapUnit(unit, now, value.asOf)) || [] };
}
