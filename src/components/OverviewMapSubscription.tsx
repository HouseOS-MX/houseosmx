'use client';
import type {StaffOverview} from '@/domain/staff-overview';
import {useRoomMapChanges} from '@/lib/use-room-map-changes';
import {useRoomMapVerificationRecovery} from '@/lib/use-room-map-verification-recovery';

export default function OverviewMapSubscription({identity,map,current,loading,refresh}:{
 identity:string;map:StaffOverview['map'];current:boolean;loading:boolean;refresh:()=>void;
}){
 const source={identity,date:map.date,revision:map.workRevision,loading,refresh};
 useRoomMapChanges({...source,enabled:true});
 useRoomMapVerificationRecovery({...source,asOf:map.inventory?.asOf,pending:map.verificationPending===true,current:current&&map.inventory?.current===true});
 return null;
}
