import styles from './CurrentWeatherIcon.module.css';
import {currentWeatherPresentation} from '@/domain/current-weather-presentation';

const cloud=<path d="M6 17a4 4 0 0 1-.4-8 5.5 5.5 0 0 1 10.6-1.6A4.8 4.8 0 1 1 18 17H6Z"/>;
const sun=<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></>;
const moon=<path d="M20 14.2A8.3 8.3 0 0 1 9.8 4 8.3 8.3 0 1 0 20 14.2Z"/>;

export function CurrentWeatherIcon({code,isDay}:{code:unknown;isDay?:number}){
 const {kind}=currentWeatherPresentation(code,isDay);
 return <svg className={styles.icon} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-current-weather-icon={kind}>
  {kind==='clear'?sun:kind==='clear-night'?moon:kind==='partly-cloudy'||kind==='partly-cloudy-night'?<>
   {kind==='partly-cloudy'?<><circle cx="7" cy="7" r="3"/><path d="M7 1v1m-5 5H1m1.8-4.2L2 2m9.2.8.8-.8"/></>:<path d="M11 8A5 5 0 0 1 5 2a5 5 0 1 0 6 9"/>}
   <path d="M9 20a4 4 0 0 1-.3-8 5 5 0 0 1 9.6-.7A4.5 4.5 0 0 1 18 20H9Z"/>
  </>:kind==='overcast'?cloud:kind==='fog'?<><path d="M5 10a4 4 0 0 1 1-7 5 5 0 0 1 9 1 4 4 0 0 1 4 6M3 14h18M5 18h14M3 22h18"/></>:kind==='drizzle'?<>{cloud}<path d="M7 21h.01M12 20h.01M17 21h.01"/></>:kind==='rain'?<>{cloud}<path d="m8 19-1 3m6-3-1 3m6-3-1 3"/></>:kind==='snow'?<>{cloud}<path d="M8 19v4m-2-2h4m6-2v4m-2-2h4"/></>:kind==='thunder'?<>{cloud}<path d="m13 13-4 6h4l-2 4"/></>:<><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4m0 3h.01"/></>}
 </svg>;
}
