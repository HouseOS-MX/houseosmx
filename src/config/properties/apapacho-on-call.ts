/** Mario's confirmed 24/7 people. A standing role or substitute never inherits this designation. */
export const apapachoOnCall247People=[
 {personId:'person-deanna',name:'Deanna'},
 {personId:'person-michael',name:'Michael'},
 {personId:'PERSON-1788384155981-sntr',name:'Jorge'},
 {personId:'PERSON-1788384241857-203k',name:'Valentin'},
] as const;
export const isApapachoOnCall247=(personId:unknown)=>typeof personId==='string'&&apapachoOnCall247People.some(person=>person.personId===personId);
