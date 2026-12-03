import GuestOperationalTask from '@/components/GuestOperationalTask';
export default async function GuestOperationalTaskPage({params}:{params:Promise<{id:string}>}){return <GuestOperationalTask id={(await params).id}/>;}
