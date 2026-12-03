'use client';
import type {ComponentProps} from 'react';
import {operatingDateFor} from '@/domain/operating-day';
import {HouseInventoryMap} from './HouseInventoryMap';
import {useTurnoverRoomMap} from '@/lib/use-turnover-room-map';

type Props = ComponentProps<typeof HouseInventoryMap> & { recoverReadiness: boolean };

export default function OverviewInventoryMap({recoverReadiness, map, ...display}: Props) {
 const recovery = useTurnoverRoomMap(recoverReadiness);
 if (!recoverReadiness) return <HouseInventoryMap {...display} map={map}/>;

 // Occupancy can arrive without dated inspection work. Use the same authorized
 // bed-level read as the dedicated map before presenting a new readiness state.
 const sameDay = recovery.inventory?.date === (map?.date || operatingDateFor(new Date(display.now)));
 const hasWork = sameDay && recovery.source.value?.current === true;
 const recovered = hasWork ? recovery.inventory : undefined;
 const unavailable = recovery.source.latestAttempt === 'FAILED' || Boolean(recovery.source.value && !hasWork);
 const historical = unavailable && map ? {...map, current:false} : null;
 return <HouseInventoryMap {...display} map={recovered ?? historical} refreshUnavailable/>;
}
