"use client";
import dynamic from 'next/dynamic';

const BarDashboardDays = dynamic(() => import('./BarDashboardDays').then(module => module.BarDashboardDays));

/** Keep the profitability view on the Bar route. Other screens need no portal
 * or animation loop to find the dashboard when navigation changes. */
export function BarAlcoholDashboardBridge(){
 return <div className="bar-alcohol-dashboard-host311" style={{gridColumn:'1 / -1',display:'grid',gap:12,minWidth:0,gridTemplateColumns:'minmax(0,1fr)'}}>
  <BarDashboardDays/>
 </div>;
}
