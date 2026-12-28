'use client';
import dynamic from 'next/dynamic';

// The derived House roster is a post-hydration effect. Keep a single mounted
// instance across navigation so returning from Bar retains its write fence.
export const PublishedRosterSync=dynamic(
 ()=>import('./OperatingSpineBridge').then(module=>module.OperatingSpineBridge),
 {ssr:false}
);
