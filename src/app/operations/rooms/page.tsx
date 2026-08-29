"use client";
import { PageHeader } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { apapacho } from "@/config/properties/apapacho";

export default function RoomsPage(){
  const { state } = useHouseRuntime();
  return <div className="page"><PageHeader eyebrow="Living House" title="Rooms + Beds" right="Highest-priority unresolved state controls card color" />
    {[1,2,3].map((floor) => <section key={floor} style={{marginBottom:22}}><div className="eyebrow" style={{marginBottom:8}}>Floor {floor}</div><div className="roomgrid">
      {apapacho.rooms.filter(r=>r.floor===floor).map((room)=>{ const status=state.rooms[room.id]; return <div className={`room ${status.toLowerCase()}`} key={room.id}><small>{room.id.replace("room-","").padStart(2,"0")} · {room.kind}</small><b>{room.name}</b><span>{status.replaceAll("_"," ")}</span></div>})}
    </div></section>)}
  </div>;
}
