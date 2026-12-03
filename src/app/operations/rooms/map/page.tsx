'use client';
import {PageHeader} from '@/components/Primitives';
import {HouseInventoryMap} from '@/components/HouseInventoryMap';
import {useTurnoverRoomMap} from '@/lib/use-turnover-room-map';
import {useTurnoverTrainingClock} from '@/lib/use-turnover-training-clock';
export default function HouseMapPage(){
 const {source,inventory}=useTurnoverRoomMap(),now=useTurnoverTrainingClock();
 return <div className="page"><PageHeader eyebrow="Operations · Physical House" title="House map" right={<>Visual inventory · no map actions<br/>Exact unit occupancy, assignment and inspection proof</>}/><section className="card">{source.state!=='CURRENT'&&<p className="policy">Current evidence is not confirmed. Unknown is not ready.</p>}<HouseInventoryMap map={inventory} now={now}/></section></div>;
}
