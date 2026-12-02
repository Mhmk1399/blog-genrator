import test from "node:test";
import assert from "node:assert/strict";
import {readResponseStream} from "../lib/openai-stream";
test("Responses streaming handles split chunks and returns only a completed response",async()=>{
 const payload={output:[{content:[{type:"output_text",text:'{"articleHtml":"safe"}'}]}]};
 const text='event: response.created\ndata: {"type":"response.created"}\n\n'+'event: response.completed\ndata: '+JSON.stringify({type:"response.completed",response:payload})+'\n\n';
 const encoded=new TextEncoder().encode(text),stream=new ReadableStream<Uint8Array>({start(controller){for(let index=0;index<encoded.length;index+=7)controller.enqueue(encoded.slice(index,index+7));controller.close();}});
 assert.deepEqual(await readResponseStream(new Response(stream,{headers:{"content-type":"text/event-stream"}})),payload);
});
test("truncated or failed generations are never accepted as complete drafts",async()=>{
 for(const data of ['data: {"type":"response.created"}\n\n','data: {"type":"response.failed"}\n\n']){
  await assert.rejects(()=>readResponseStream(new Response(data,{headers:{"content-type":"text/event-stream"}})),/OpenAI/);
 }
});
