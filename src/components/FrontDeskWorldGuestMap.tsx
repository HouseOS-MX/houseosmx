'use client';
import {memo} from 'react';
import {Card} from './Primitives';
import {WorldGuestMap} from './WorldGuestMap';
import {openCountryContextGaps} from '@/domain/country-context-gaps';
import type {StaffSection} from '@/domain/staff-overview';
import type {WorldGuestMapSummary} from './WorldGuestMap';
import styles from './FrontDeskWorldGuestMap.module.css';

/** Presentation only: consumes the existing Front Desk reader, with no requests of its own. */
export const FrontDeskWorldGuestMap=memo(function FrontDeskWorldGuestMap({section}:{section:StaffSection<WorldGuestMapSummary>}){
 if(section.state==='RESTRICTED')return null;
 const country=section.data,retained=section.state==='LAST_CONFIRMED';
 const meta=country?`${country.representedGuests} / ${country.totalGuests} guests represented · ${country.uniqueCountries} countr${country.uniqueCountries===1?'y':'ies'} · ${country.unknownGuests} unresolved${retained?' · Last confirmed':''}`:'Country population unavailable';
 return <Card title="House makeup · countries represented" meta={meta} className={styles.card}>
  <div data-frontdesk-section="countries"><WorldGuestMap selectionOnly summary={country??undefined} retained={retained} failed={section.state==='UNAVAILABLE'} confirmedAt={section.asOf??undefined} onViewGaps={country?()=>openCountryContextGaps(country):undefined}/>
   <p className={styles.source} data-source-state={section.state}>{section.state.replaceAll('_',' ')} · {section.source}{section.asOf?` · confirmed ${section.asOf}`:''}{section.state==='UNAVAILABLE'?' · Complete source evidence is unavailable.':''}</p>
  </div>
 </Card>;
},(previous,next)=>previous.section.data===next.section.data&&previous.section.state===next.section.state&&previous.section.asOf===next.section.asOf&&previous.section.source===next.section.source);
