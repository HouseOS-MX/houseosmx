'use client';
import type {ReactNode} from 'react';
import type {KpiAssessment} from '@/domain/overview-kpi-performance';
import {OverviewKpiStatus,kpiStatusStyles} from './OverviewKpiStatus';
import styles from '@/app/operations/overview/overview.module.css';

type Metric={label:string;value:string;meta:string;assessment?:KpiAssessment};
/** Existing Overview segment presentation, shared without mounting any data reader. */
export function OverviewMetricGroups({items,barSales,financial=false}:{items:Metric[];barSales?:ReactNode;financial?:boolean}){
 const category=(label:string)=>items.filter(item=>item.label.startsWith(`${label} `));
 const groups=[{label:'Dorm',items:category('Dorm')},{label:'Private',items:category('Private')},{label:'Money',items:items.filter(item=>!item.label.startsWith('Dorm ')&&!item.label.startsWith('Private '))}].filter(group=>group.items.length||(group.label==='Money'&&barSales));
 return <div className={styles.financialGroups}>{groups.map(group=><div key={group.label} role="group" aria-label={`${group.label} ${financial?'financial':'operating'} metrics`} className={`${styles.financialGroup} ${group.items.length===2&&!(group.label==='Money'&&barSales)?styles.financialPair:''}`}><h4>{group.label}</h4><div className={styles.metricGrid} style={group.items.length===1&&!(group.label==='Money'&&barSales)?{gridTemplateColumns:'1fr'}:undefined}>{group.items.map(item=><div className={`${styles.metric} ${item.assessment?kpiStatusStyles.metric:''}`} data-kpi-status={item.assessment?.status} key={item.label}><span className={styles.metricLabel}>{item.label}</span><b className={styles.metricValue}>{item.value}</b><small className={styles.metricMeta}>{item.meta}</small>{item.assessment&&<OverviewKpiStatus assessment={item.assessment}/>}</div>)}{group.label==='Money'?barSales:undefined}</div></div>)}</div>;
}
