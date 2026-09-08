import {HistoricalClearancePanel} from '@/components/HistoricalClearancePanel';
export default async function Page({searchParams}:{searchParams:Promise<{sourceRef?:string}>}){const {sourceRef=''}=await searchParams;return <HistoricalClearancePanel sourceRef={sourceRef}/>;}

