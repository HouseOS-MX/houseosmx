import {Suspense,type ReactNode} from 'react';
import StandardWorkspaceEntry from '@/components/StandardWorkspaceEntry';
export default function ToolsLayout({children}:{children:ReactNode}){return <><Suspense fallback={null}><StandardWorkspaceEntry/></Suspense>{children}</>;}
