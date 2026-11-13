'use client';
import {useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {BarManualPurchase} from './BarManualPurchase';
import {BarAlcoholDynamicCost} from './BarAlcoholDynamicCost';
import {barCalendarDate} from '@/domain/bar-replenishment';
import type {AlcoholReplenishmentSupply,PurchasingFact} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
type Props={propertyId?:string;items:AlcoholReplenishmentSupply[];thresholds:BarInventoryThreshold[];freshness:'LIVE'|'STALE'|'UNAVAILABLE';truncated:boolean;asOf?:string;refreshKey?:string};
function AuthorizedSummary(props:Props&{canReadSales:boolean}){
 const [purchases,setPurchases]=useState<PurchasingFact|null>(null);
 return <BarManualPurchase propertyId={props.propertyId} sourceAsOf={props.refreshKey??props.asOf} onRead={setPurchases} onSaved={fact=>{if(fact.period===barCalendarDate().slice(0,7))setPurchases(fact)}} render={(action,form)=><BarAlcoholDynamicCost {...props} compact refreshKey={props.refreshKey??props.asOf} purchases={purchases} purchaseAction={action} purchaseForm={form}/>}/>;
}
export function BarDashboardPurchasing(props:Props){
 const {user,profile}=useAccessSession();
 if(!user?.id||!profile||!hasPropertyAccess(profile,props.propertyId||'8335835769864192')||!hasPermission(profile,'BAR_STOCK_VIEW'))return <section className="card tool-full" aria-label="Dynamic alcohol cost"><div className="cardhead"><h3>Alcohol purchasing · dynamic cost</h3><span>RESTRICTED</span></div><p>Existing property Bar inventory access is required. No purchasing source has been loaded.</p></section>;
 const canReadSales=hasPermission(profile,'HOUSE_OVERVIEW_VIEW')&&(['BAR_VIEW','BAR_PERFORMANCE_VIEW','REPORT_FINANCE_VIEW'] as const).some(permission=>hasPermission(profile,permission));
 return <AuthorizedSummary key={`${user.id}:${props.propertyId}`} {...props} canReadSales={canReadSales}/>;
}
