/** Read Responses SSE safely across arbitrary TCP chunk boundaries. */
export async function readResponseStream(response:Response) {
  if(!response.body)throw new Error("OpenAI response stream was empty");
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let buffer="",bytes=0;
  try {
    while(true){
      const chunk=await reader.read();
      if(chunk.done)break;
      bytes+=chunk.value.byteLength;
      if(bytes>15_000_000)throw new Error("OpenAI response exceeded the size limit");
      buffer+=decoder.decode(chunk.value,{stream:true});
      const events=buffer.split(/\r?\n\r?\n/);buffer=events.pop()||"";
      for(const block of events){
        const data=block.split(/\r?\n/).filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trimStart()).join("\n");
        if(!data||data==="[DONE]")continue;
        let event:{type?:string;response?:unknown};
        try {event=JSON.parse(data);}catch{throw new Error("OpenAI stream returned invalid event data");}
        if(event.type==="response.completed"&&event.response)return event.response;
        if(["response.failed","response.incomplete","error"].includes(event.type||""))throw new Error("OpenAI could not complete this draft. Retry the unfinished stage.");
      }
    }
    throw new Error("OpenAI connection ended before generation completed. Retry the unfinished stage.");
  }catch(error){
    if(error instanceof Error && error.message.startsWith("OpenAI"))throw error;
    throw new Error("OpenAI generation connection was interrupted. Retry this stage; completed work remains saved.");
  }finally{await reader.cancel().catch(()=>undefined);reader.releaseLock();}
}
