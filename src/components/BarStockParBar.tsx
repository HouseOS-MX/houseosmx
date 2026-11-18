import {barConfirmedUnit} from '@/domain/bar-count-units';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import styles from './BarStockParBar.module.css';

type Props={
 item:{uuid:string;supplyId:string|null;name:string;presentationName:string|null;presentationUnit:string|null;currentCountPresentation:number;lastCountDate:string|null};
 threshold?:BarInventoryThreshold;
 standardAvailable:boolean;
 freshness:'LIVE'|'STALE'|'UNAVAILABLE';
};
const percent=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});

/** Presentation only: PAR coverage is not a MIN alarm or a physical-stock verification. */
export function BarStockParBar({item,threshold,standardAvailable,freshness}:Props){
 const confirmed=threshold?.supplyUuid===item.uuid&&barConfirmedUnit(item,threshold);
 const ratio=threshold&&threshold.ideal>0?item.currentCountPresentation/threshold.ideal*100:NaN;
 const available=standardAvailable&&Boolean(confirmed)&&Number.isFinite(threshold?.ideal)&&Number.isFinite(ratio);
 const counted=Boolean(item.lastCountDate&&Number.isFinite(Date.parse(item.lastCountDate)));
 const qualified=freshness==='LIVE';
 const band=!available||!qualified?'neutral':ratio>50?'green':ratio>=30?'yellow':'red';
 const label=available?`${!counted?'Reported ':''}${percent.format(ratio)}% PAR`:'PAR unavailable';
 const qualification=!standardAvailable?'Standard unconfirmed':!confirmed?'Unit unconfirmed':!available?'Valid PAR required':freshness!=='LIVE'?'Source stale / unavailable':!counted?'Count required':null;
 return <div className={styles.signal} data-band={band}>
  <span className={styles.track} {...(available?{role:'meter','aria-label':`${item.name} stock relative to PAR`,'aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':Math.max(0,Math.min(100,ratio)),'aria-valuetext':`${label}${qualification?` · ${qualification}`:''}. PAR percentage only; see separate MIN status.`}:{'aria-hidden':true})}>
   <span className={styles.fill} style={{width:`${available?Math.max(0,Math.min(100,ratio)):0}%`}}/>
  </span>
  <span className={styles.caption}>{label}{qualification&&<> · {qualification}</>}</span>
 </div>;
}
