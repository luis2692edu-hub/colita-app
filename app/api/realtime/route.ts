import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request:NextRequest){
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return new Response("Supabase no está configurado",{status:503});
 const encoder=new TextEncoder();
 const stream=new ReadableStream<Uint8Array>({
  start(controller){
   const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
   const channel=client.channel("colita-live").on("postgres_changes",{event:"*",schema:"public",table:"queue_tickets"},()=>{try{controller.enqueue(encoder.encode("data: update\n\n"))}catch{}}).on("postgres_changes",{event:"*",schema:"public",table:"businesses"},()=>{try{controller.enqueue(encoder.encode("data: update\n\n"))}catch{}}).subscribe();
   const heartbeat=setInterval(()=>{try{controller.enqueue(encoder.encode(": ping\n\n"))}catch{}},20000);
   const close=()=>{clearInterval(heartbeat);void client.removeChannel(channel);try{controller.close()}catch{}};
   request.signal.addEventListener("abort",close,{once:true});
  },
  cancel(){},
 });
 return new Response(stream,{headers:{"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no"}});
}
