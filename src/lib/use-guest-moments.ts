"use client";
import {useSharedState} from "@/lib/use-shared-state";
import {mergeGuestMomentState,normalizeGuestMomentState,type GuestMomentState} from "@/domain/guest-moments";

const STORAGE_KEY="houseos-guest-moments-v1";

export function useGuestMoments(){
 return useSharedState<GuestMomentState>("guest-moments",{},STORAGE_KEY,{normalize:normalizeGuestMomentState,mergeRemote:mergeGuestMomentState});
}
