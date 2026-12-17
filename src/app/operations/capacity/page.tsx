import {redirect} from 'next/navigation';

// Front Desk enforces the same FRONT_DESK_VIEW permission as this retired page.
export default function PreviousCapacityPage(){
 redirect('/app');
}
