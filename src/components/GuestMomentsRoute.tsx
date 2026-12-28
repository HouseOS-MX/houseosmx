'use client';
import dynamic from 'next/dynamic';
import {usePathname} from 'next/navigation';
import {guestMomentsRouteSupported} from '@/domain/guest-moments-route';

const GuestMoments=dynamic(()=>import('./GuestMomentsBridge').then(module=>module.GuestMomentsBridge),{ssr:false});

// Only the three screens that host this panel need its forms and charts.
// The bridge still checks the current account and property before reading data.
export function GuestMomentsRoute(){
 const path=usePathname();
 return guestMomentsRouteSupported(path)?<GuestMoments/>:null;
}
