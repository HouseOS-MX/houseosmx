import type {Team} from './event-board';

export const fileLimit=2*1024*1024;
export const documentType=(name:string)=>name.toLowerCase().endsWith('.pdf')?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export type BriefFile={
 id:string;team:Team;name:string;size:number;by:string;at:string;fromTemplate?:boolean;
};
export type DocumentList={
 files:BriefFile[];templates:BriefFile[];canAttach:boolean;canPublish:boolean;
};
