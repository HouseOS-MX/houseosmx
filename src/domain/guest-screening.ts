import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';

export const screeningProperty='8335835769864192';
export function screeningRights(user:{role:string}|null|undefined,profile:AccessProfile|null|undefined){
 const role=user?.role??'';
 const eligible=!!profile&&hasPropertyAccess(profile,screeningProperty)&&hasPermission(profile,'GUEST_CASE_VIEW');
 const manage=!!eligible&&['Owner','General Manager','Operations Manager'].includes(role)&&hasPermission(profile,'GUEST_CONDUCT_REMOVAL_OUTCOME')&&!profile.frontDeskOnly;
 const verify=manage||!!eligible&&['Front Desk Lead','Reception','Night Staff'].includes(role)&&hasPermission(profile,'FRONT_DESK_VIEW');
 return {feed:verify,verify,manage,approve:manage};
}
export type ScreenAlert={
 id:string;tone:'red'|'amber';stage:'UPCOMING'|'TODAY'|'IN_HOUSE'|'MANUAL';
 ack?:{by:string;at:string};raisedAt:string;version:number;confirmed:boolean;
};
export type ScreeningFeed={ok:true;alerts:ScreenAlert[];canManage:boolean;canVerify:boolean;fresh:boolean;complete:boolean;asOf:string|null;now:string;validUntil?:number;pending:number;active:number};
export type Restriction={
 id:string;version:number;state:'PENDING'|'REVIEW'|'DENY'|'DECLINED'|'REVOKED'|'EXPIRED';
 name:string;birthDate:string|null;caseId?:string;reservationID?:string;reason:string;by:string;createdAt:string;
 reviewOn?:string;expiresOn?:string;hasImage:boolean;
};
export type CheckDetail=ScreenAlert&{
 name:string;reservationID:string;checkIn:string;checkOut:string;savedName:string;
 basis:'PROFILE'|'NAME_DOB'|'NAME'|'STAFF';hasImage:boolean;arrived:boolean;
 reportedInHouse?:boolean;removalStarted?:boolean;
 response?:'MATCH'|'DIFFERENT'|'UNSURE'|'UPHELD';policy:'REVIEW'|'DENY';
 reviewId:string;reviewVersion:number;result?:string;
};
export type ScreeningCase={id:string;time:string;reservationID:string;label:string;people:{name:string;key:string}[]};
export type ScreeningBoard=Omit<ScreeningFeed,'alerts'>&{
 alerts:CheckDetail[];reviews:Restriction[];cases:ScreeningCase[];today:string;
 history:{at:string;by:string;action:string;id:string;reason?:string}[];
 recent:CheckDetail[];
};
