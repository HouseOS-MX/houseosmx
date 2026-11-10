"use client";
import type {ReactNode} from 'react';
import type {OverviewSourceResult} from '@/domain/overview-source-result';
import styles from './LoadingFeedback.module.css';

/** No private content or cached values are read by this pre-authorization view. */
export function SessionLoading(){
 return <main className={styles.startup} aria-busy="true"><section className={styles.startupCard} role="status" aria-live="polite"><div className={styles.brand}><span className="mark" aria-hidden="true"/>HOUSE OS</div><h1>Opening the house.</h1><p>Checking your session and access…</p><div className={styles.track} aria-hidden="true"/><small>Protected information appears after access is verified.</small></section></main>;
}
export function LoadingCard({label,className='',children}:{label:string;className?:string;children?:ReactNode}){
 return <section className={`card ${styles.placeholder} ${className}`} aria-label={`Loading ${label}`} aria-busy="true" data-loading-card=""><div className="cardhead"><h3>{label}</h3><span>Loading</span></div><div className={styles.lines} aria-hidden="true"><i/><i/><i/></div>{children}</section>;
}
type FeedbackSource=OverviewSourceResult<unknown>&{loading?:boolean;refresh?:()=>void};
/** Adds feedback to the existing read; retry never creates another reader or polling loop. */
export function SourceFeedback({source,label}:{source:FeedbackSource;label:string}){
 const confirmation=source.lastConfirmedAt?<> Last confirmed <time dateTime={source.lastConfirmedAt}>{source.lastConfirmedAt}</time>.</>:null;
 if(source.latestAttempt==='FAILED')return <div className={styles.feedback} role="alert"><strong>{source.value?`${label} refresh unavailable`:`${label} unavailable`}</strong><span>{source.value?(source.lastConfirmedValue===null?'Showing available saved sections; the complete read was not confirmed.':'Showing previously confirmed information.'):'No confirmed information could be loaded.'}{confirmation} {source.error}</span>{source.refresh&&<button type="button" className="btn" disabled={source.loading} onClick={source.refresh}>{source.loading?'Retrying…':'Retry'}</button>}</div>;
 if(source.loading&&source.value)return <p className={styles.refreshing} role="status">{source.lastConfirmedValue===null?`Loading remaining ${label.toLowerCase()} sections · available saved information stays visible.`:`Refreshing ${label.toLowerCase()} · keeping the displayed information.`}{confirmation}</p>;
 return null;
}
export function SourceBoundary({source,label,children,className='',available=false}:{source:FeedbackSource;label:string;children:ReactNode;className?:string;available?:boolean}){
 if(!available&&source.value===null&&source.latestAttempt===null)return <LoadingCard label={label} className={className}/>;
 if(!available&&source.value===null&&source.latestAttempt==='FAILED')return <section className={`card ${className}`}><SourceFeedback source={source} label={label}/></section>;
 return <><SourceFeedback source={source} label={label}/>{children}</>;
}
