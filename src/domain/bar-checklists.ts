/** Jorge's supplied lists, translated into English. Recording completion is not a stock, cash or message action. */
export const BAR_CHECKLIST_PROPERTY='8335835769864192';
export const BAR_CHECKLIST_VERSION=1;
export type BarChecklistPhase='OPENING'|'CLOSING';
export type BarChecklistItem={id:string;title:string;instructions:string};
export const barChecklistItems:Record<BarChecklistPhase,readonly BarChecklistItem[]>={
 OPENING:[
  {id:'attendance-cash',title:'Attendance and cash',instructions:'Record your arrival. Receive and count the cash drawer. Send the required cash evidence through the existing channel.'},
  {id:'general-check',title:'General area check',instructions:'Check the whole terrace, including sofas, bar, common areas, grass and floor, to see that the closing work was completed properly.'},
  {id:'pos-equipment',title:'POS and equipment',instructions:'Sign in to the POS. Clean and charge payment terminals, iPads, karaoke equipment, megaphone and microphones as applicable.'},
  {id:'bar-cleaning',title:'Bar cleaning',instructions:'Clean the whole bar, including surfaces and the areas beneath stations and equipment.'},
  {id:'terrace-cleaning',title:'Terrace cleaning',instructions:'Clean common areas, tables, chairs and stools. Clear cigarette litter, bottles and glasses.'},
  {id:'stations',title:'Complete stations',instructions:'Set out mats, jiggers, shakers, scales, cutting board, knife, citrus press, bottle opener, strainer, cloths, tongs and menus.'},
  {id:'supplies-bottles',title:'Supplies and bottles',instructions:'Set out salt, Tajín, limes, garnishes and mixers at each station. Clean the bottle area, arrange spirits and change pourers when needed.'},
  {id:'fruit-pulps',title:'Fruit pulps',instructions:'Check and prepare pulps; change bottles or pourers when needed. The supplied list calls for at least 3 litres of each pulp daily; confirm quantities against demand, freshness and the authorized preparation standard. Taste each pulp and discard any that is no longer fit for use.'},
  {id:'audio-tv',title:'Audio and televisions',instructions:'Connect the audio system, play suitable music and turn on televisions with the appropriate channel or content.'},
  {id:'terrace-setup',title:'Terrace setup',instructions:'Clean tables and chairs, arrange furniture, sweep and place ashtrays only in the designated smoking area, following House rules.'},
  {id:'ice-refrigeration',title:'Ice and refrigeration',instructions:'Clean the relevant refrigerator and stock the ice bin. Obtain ice if needed. Clean refrigerators inside and out, including pulp, ice and beer areas.'},
  {id:'beer-supplies',title:'Beer and supplies',instructions:'Organize beer boxes and move full boxes to their assigned location. Restock beer. Stock and organize spirits, soft drinks, garnishes and fruit for the night as needed.'},
  {id:'rotation',title:'Inventory rotation',instructions:'Rotate fruit, limes and pulps. Check dates, condition and storage.'},
  {id:'guest-activities',title:'Guest activities',instructions:'Make board games available to guests. Send authorized promotion and activity messages through designated channels.'},
  {id:'group-messages',title:'Group messages',instructions:'Send the necessary messages to the activities group chat. Announce the 18:00 shot at 16:00, with a final reminder at 17:30.'},
 ],
 CLOSING:[
  {id:'station-breakdown',title:'Bar breakdown',instructions:'Take down and thoroughly clean the station: mats, shakers, tools, empty containers and decorations.'},
  {id:'bottle-measurement',title:'Bottle measurement',instructions:'Measure liquid remaining in open bottles using the authorized bottle-measurement method (paleo). Record the results through the existing process.'},
  {id:'storage',title:'Storage',instructions:'Return spirits, juices, soft drinks, garnishes and games to their assigned places. Protect perishable products and secure alcohol.'},
  {id:'bar-backbar',title:'Bar and back bar',instructions:'Thoroughly clean surfaces, lower areas, equipment and the ice bin.'},
  {id:'shutdown',title:'Shutdown',instructions:'Turn off lights, nonessential equipment, televisions, heaters and candles. Turn off or charge terminals and iPads according to procedure. Keep required refrigeration and security systems running.'},
  {id:'pos-close',title:'POS closing',instructions:'Complete the POS closing and sign out.'},
  {id:'cash-close',title:'Cash count and reconciliation',instructions:'Count, reconcile and separate cash according to procedure. Document differences and secure the money through the existing process.'},
  {id:'equipment-glassware',title:'Equipment and glassware',instructions:'Wash all service equipment and glassware and return it to its proper place.'},
  {id:'terrace-reset',title:'Terrace reset',instructions:'Clean chairs, tables, stools and ashtrays. Arrange furniture, sweep and collect rubbish across the whole terrace.'},
  {id:'rubbish',title:'Rubbish removal',instructions:'Take out rubbish, replace bags and leave waste areas clean.'},
  {id:'security',title:'Security',instructions:'Fit the required padlocks and secure storage areas and entrances according to procedure, keeping required emergency exits usable.'},
 ],
};
export type BarChecklistCompletion={phase:BarChecklistPhase;itemId:string;operationId:string;completedAt:string;completedBy:string};
export type BarChecklistSnapshot={version:1;date:string;operatingDate:string;revision:number;completions:BarChecklistCompletion[]};
export type BarChecklistCommand={version:1;date:string;phase:BarChecklistPhase;itemId:string;operationId:string;expectedRevision:number};
export type BarChecklistReceipt=BarChecklistCompletion&{actorUserId:string;actorRole:string;requestedRevision:number};
export type BarChecklistDay={version:1;propertyId:typeof BAR_CHECKLIST_PROPERTY;date:string;history:BarChecklistReceipt[]};
export class BarChecklistError extends Error{constructor(message:string,readonly status=409){super(message);}}
export function isBarChecklistDate(value:unknown):value is string{return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
export function parseBarChecklistCommand(value:unknown):BarChecklistCommand{
 const v=value as BarChecklistCommand;
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='date,expectedRevision,itemId,operationId,phase,version'||v.version!==BAR_CHECKLIST_VERSION||!isBarChecklistDate(v.date)||!['OPENING','CLOSING'].includes(v.phase)||!barChecklistItems[v.phase].some(item=>item.id===v.itemId)||typeof v.operationId!=='string'||!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v.operationId)||!Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<0)throw new BarChecklistError('Invalid checklist completion. Nothing was saved.',400);
 return v;
}
export function readBarChecklistDay(value:unknown,date:string):BarChecklistDay{
 const v=value as BarChecklistDay;
 if(!v||v.version!==1||v.propertyId!==BAR_CHECKLIST_PROPERTY||v.date!==date||!Array.isArray(v.history)||v.history.length>26)throw new BarChecklistError('Saved checklist history is unavailable. Nothing was reset.',503);
 const items=new Set<string>(),operations=new Set<string>();
 for(const row of v.history){
  if(!row||!['OPENING','CLOSING'].includes(row.phase)||!barChecklistItems[row.phase]?.some(item=>item.id===row.itemId)||typeof row.operationId!=='string'||!row.actorUserId||!row.actorRole||!row.completedBy||!Number.isSafeInteger(row.requestedRevision)||row.requestedRevision<0||!Number.isFinite(Date.parse(row.completedAt))||items.has(row.phase+':'+row.itemId)||operations.has(row.operationId))throw new BarChecklistError('Saved checklist history is inconsistent. Nothing was reset.',503);
  items.add(row.phase+':'+row.itemId);operations.add(row.operationId);
 }
 return v;
}
