'use client';

import Link from 'next/link';
import {useAccessSession} from '@/components/AccessGate';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import './drink-counter.css';

export default function DrinkCounterPage(){
 const {profile,logout}=useAccessSession();
 const exitHref=['/operations/bar','/tools/schedule','/tools/training'].find(href=>canAccessProductionPath(profile,href));
 return <div className="drink-counter-page"><div className="drink-counter-controls">{exitHref?<Link href={exitHref} prefetch={false} className="drink-counter-exit">← Exit Counter</Link>:<button type="button" className="drink-counter-exit" onClick={()=>void logout()}>← Exit Counter</button>}</div><iframe title="World at the Bar / Drink Counter" src="/api/bar/drink-counter/document" className="drink-counter-frame"/></div>;
}
