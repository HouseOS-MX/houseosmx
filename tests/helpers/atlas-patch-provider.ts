// Existing scenarios describe intended final answers. Encode their repair
// responses using the new provider PATCH wire format without changing fixtures.
// The request schema supplies the exact authorized keys; production validation
// still decides whether each supplied correction is supported and valid.
export async function asAtlasPatchProviderResponse(response:Response,init?:RequestInit){
  const request=JSON.parse(String(init?.body||"{}"));
  if(request.text?.format?.name!=="atlas_bounded_reasoning_patch")return response;
  const payload=await response.clone().json(),message=payload.output?.find((item:any)=>item.type==="message"),content=message?.content?.find((item:any)=>item.type==="output_text");
  if(!content)return response;
  let answer:any;try{answer=JSON.parse(content.text)}catch{return response}
  if(answer.patches)return response;
  const properties=request.text.format.schema.properties.patches.properties;
  const basis=JSON.parse(String(request.input[0].content).split("FROZEN CANONICAL REASONING BASIS\n")[1]);
  const patches=Object.fromEntries(Object.keys(properties).map(path=>{
    const target=basis.repairTargets.find((item:any)=>item.targetId===path);
    const value=target?.obligationId?answer.requiredFindings?.find((item:any)=>item.obligationId===target.obligationId)?.[target.field]:path.split(/[.\[\]]/).filter(Boolean).reduce((row:any,key)=>row?.[key],answer);
    return[path,{value}];
  }));
  content.text=JSON.stringify({patches});
  return new Response(JSON.stringify(payload),{status:response.status,headers:response.headers});
}
