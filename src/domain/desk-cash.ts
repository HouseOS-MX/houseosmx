import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';

export const deskCashProperty='8335835769864192';

// Use the signed-in role AND resolved access. Neither the role switcher nor
// having Front Desk visibility in another department authorizes an entry.
export function canEnterDeskCash(user:{role:string;active:boolean},profile:AccessProfile|null){
 return user.active===true&&['Reception','Front Desk Lead','Night Staff'].includes(user.role)
  &&!!profile&&hasPropertyAccess(profile,deskCashProperty)&&hasPermission(profile,'FRONT_DESK_VIEW')
  &&!hasPermission(profile,'MONEY_CONTROL');
}

export const deskPurchaseTypes={PNL_COST:'Operating expense',INVENTORY:'Inventory purchase',CAPITAL:'Equipment or capital asset'} as const;
export const deskCategory=(c:{level2:string;level3:string})=>
 ['Guest Services','Utilities and Services','Cleaning Housekeeping','Maintenance Repairs','Bar','Office and IT','Equipment Purchases'].includes(c.level2)
 ||['Meals','Travel','Promotional Material Printing'].includes(c.level3);
