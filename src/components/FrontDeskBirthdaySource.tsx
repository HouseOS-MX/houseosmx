'use client';
import {createContext,useContext,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {FrontDeskStartup,useFrontDeskStartup} from '@/lib/front-desk-startup';
import {useBirthdayCalendarDate,useFrontDeskBirthdays} from '@/lib/use-front-desk-birthdays';

// The existing reader is owned by this authenticated React tree, never a module cache.
const Source=createContext<ReturnType<typeof useFrontDeskBirthdays>|null>(null);
export function FrontDeskBirthdaySource({children}:{children:ReactNode}){
 const pathname=usePathname();
 return <FrontDeskStartup active={pathname==='/app'}><BirthdayReader pathname={pathname}>{children}</BirthdayReader></FrontDeskStartup>;
}
function BirthdayReader({pathname,children}:{pathname:string;children:ReactNode}){
 const date=useBirthdayCalendarDate(),{waiting}=useFrontDeskStartup();
 const source=useFrontDeskBirthdays(date,['/app','/operations/bar','/operations/guest-care'].includes(pathname),waiting);
 return <Source.Provider value={source}>{children}</Source.Provider>;
}
export const useSharedFrontDeskBirthdays=()=>useContext(Source);
export function useFrontDeskBirthdaySource(date:string){
 const shared=useSharedFrontDeskBirthdays(),fallback=useFrontDeskBirthdays(date,shared===null);
 return shared??fallback;
}
