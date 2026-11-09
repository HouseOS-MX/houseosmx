/** House and Tools can grow past the function's buffered response limit. Stream the same
 * authorized JSON envelope; no pagination, truncation or change to saved truth. */
export function sharedDocumentResponse(scope:string,value:unknown,status=200){
 if(scope!=='tools'&&scope!=='house')return Response.json(value,{status,headers:{'cache-control':'no-store'}});
 const bytes=new TextEncoder().encode(JSON.stringify(value));let offset=0;
 return new Response(new ReadableStream<Uint8Array>({pull(controller){
  if(offset===bytes.length){controller.close();return;}
  const end=Math.min(offset+64*1024,bytes.length);controller.enqueue(bytes.subarray(offset,end));offset=end;
 }}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
}
