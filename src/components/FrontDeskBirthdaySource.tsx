'use client';
import {createContext,useContext,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {useBirthdayCalendarDate,useFrontDeskBirthdays} from '@/lib/use-front-desk-birthdays';

// The existing reader is owned by this authenticated React tree, never a module cache.
const Source=createContext<ReturnType<typeof useFrontDeskBirthdays>|null>(null);
export function FrontDeskBirthdaySource({children}:{children:ReactNode}){
 const date=useBirthdayCalendarDate(),pathname=usePathname();
 const source=useFrontDeskBirthdays(date,['/app','/operations/bar','/operations/guest-care'].includes(pathname));
 return <Source.Provider value={source}>{children}</Source.Provider>;
}
export const useSharedFrontDeskBirthdays=()=>useContext(Source);
export function useFrontDeskBirthdaySource(date:string){
 const shared=useSharedFrontDeskBirthdays(),fallback=useFrontDeskBirthdays(date,shared===null);
 return shared??fallback;
}
