export const MAX_EVIDENCE_BYTES=15*1024*1024;
export class EvidenceValidationError extends Error{}
const ascii=(bytes:Uint8Array,start:number,end:number)=>String.fromCharCode(...bytes.slice(start,end));
export function detectedEvidenceType(bytes:Uint8Array):string|null{
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((byte,index)=>bytes[index]===byte))return"image/png";
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return"image/jpeg";
 if(bytes.length>=6&&["GIF87a","GIF89a"].includes(ascii(bytes,0,6)))return"image/gif";
 if(bytes.length>=12&&ascii(bytes,0,4)==="RIFF"&&ascii(bytes,8,12)==="WEBP")return"image/webp";
 if(bytes.length>=12&&ascii(bytes,4,8)==="ftyp")return ascii(bytes,8,12)==="qt  "?"video/quicktime":["isom","iso2","mp41","mp42","avc1","M4V ","MSNV"].includes(ascii(bytes,8,12))?"video/mp4":null;
 if(bytes.length>=4&&[26,69,223,163].every((byte,index)=>bytes[index]===byte)&&ascii(bytes,0,Math.min(bytes.length,4096)).includes("webm"))return"video/webm";
 return null;
}
export function validateEvidenceMedia(bytes:Uint8Array,declaredType:string){
 if(bytes.byteLength<1||bytes.byteLength>MAX_EVIDENCE_BYTES)throw new EvidenceValidationError("Evidence must be between 1 byte and 15 MB.");
 const detected=detectedEvidenceType(bytes),declared=declaredType.toLowerCase().trim().replace(/^image\/jpg$/,"image/jpeg");
 if(!detected||detected!==declared)throw new EvidenceValidationError("Evidence must be a matching JPEG, PNG, GIF, WebP, MP4, WebM or QuickTime file. SVG, HTML and mismatched file types are not accepted.");
 return detected;
}
export const evidenceResponseHeaders=(type:string,filename:string)=>({"content-type":type,"content-disposition":`${detectedInline(type)?"inline":"attachment"}; filename*=UTF-8''${encodeURIComponent(filename)}`,"content-security-policy":"sandbox; default-src 'none'","x-content-type-options":"nosniff","cache-control":"private, no-store"});
const detectedInline=(type:string)=>["image/png","image/jpeg","image/gif","image/webp","video/mp4","video/webm","video/quicktime"].includes(type);
