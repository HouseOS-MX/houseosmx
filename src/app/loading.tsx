import {LoadingCard} from '@/components/LoadingFeedback';
/** This route fallback is mounted inside the existing AccessGate and route boundary. */
export default function Loading(){return <div className="page"><p role="status">Opening this view…</p><div className="grid"><LoadingCard label="House OS view" className="span12"/></div></div>}
