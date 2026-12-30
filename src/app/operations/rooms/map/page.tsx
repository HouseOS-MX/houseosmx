'use client';
import {PageHeader} from '@/components/Primitives';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {HouseInventoryMap} from '@/components/HouseInventoryMap';
import {useTurnoverRoomMap} from '@/lib/use-turnover-room-map';
import {useTurnoverTrainingClock} from '@/lib/use-turnover-training-clock';
export default function HouseMapPage(){
 const {profile,verification}=useAccessSession();
 const canInspect=verification==='AUTHENTICATED'&&!!profile&&hasPermission(profile,'BED_READY_VERIFY')&&hasPermission(profile,'FRONT_DESK_VIEW');
 const {inventory}=useTurnoverRoomMap(),now=useTurnoverTrainingClock();
 return <div className="page"><PageHeader eyebrow="Operations · Physical House" title="House map" right={<>{canInspect?"Inspect submitted rooms as soon as Cleaning finishes":"Visual inventory"}<br/>Exact unit occupancy, assignment and inspection proof</>}/><section className="card"><HouseInventoryMap canInspect={canInspect} map={inventory} now={now}/></section></div>;
}
