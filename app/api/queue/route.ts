import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const headers = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Falta configurar Supabase en el servidor.");
  return { url: url.replace(/\/$/, ""), headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" } };
};
async function rest(path:string, init:RequestInit={}) {
  const cfg=headers();
  const res=await fetch(`${cfg.url}/rest/v1/${path}`,{...init,headers:{...cfg.headers,...(init.headers||{})},cache:"no-store"});
  const body=await res.text();
  if(!res.ok) throw new Error(body||"Error de Supabase");
  return body?JSON.parse(body):null;
}
function fail(error:unknown,status=500){return NextResponse.json({error:error instanceof Error?error.message:"No se pudo conectar con Colita."},{status})}

export async function GET(request:NextRequest){
 try{
  const visitor=request.nextUrl.searchParams.get("visitor_id")||"";
  const panel=request.nextUrl.searchParams.get("panel")==="1";
  if(panel&&(!process.env.COLITA_MERCHANT_PIN||request.headers.get("x-merchant-pin")!==process.env.COLITA_MERCHANT_PIN)) return NextResponse.json({error:"Código de comercio incorrecto."},{status:401});
  const businesses=await rest("businesses?select=id,name,category,location,service_minutes,is_open,accent,is_demo,demo_people_waiting&order=name");
  const tickets=panel
   ? await rest("queue_tickets?select=id,business_id,visitor_id,customer_name,source,status,ticket_number,joined_at,reserved_until,service_started_at,service_point,people_ahead_at_join,estimated_wait_at_join,paused_at,paused_seconds&status=in.(waiting,called,reserved,serving,paused)&order=joined_at.asc")
   : visitor ? await rest(`queue_tickets?select=id,business_id,visitor_id,customer_name,source,status,ticket_number,joined_at,reserved_until,service_started_at,service_point,people_ahead_at_join,estimated_wait_at_join,paused_at,paused_seconds&visitor_id=eq.${encodeURIComponent(visitor)}&status=in.(waiting,called,reserved,serving,paused)&order=joined_at.asc`) : [];
  const counts=await rest("queue_tickets?select=business_id,visitor_id,status,joined_at,ticket_number&status=in.(waiting,called,reserved,serving,paused)");
  const enriched=businesses.map((b:{id:string;service_minutes:number;demo_people_waiting:number;is_demo:boolean})=>{const real=counts.filter((x:{business_id:string;status:string})=>x.business_id===b.id&&(x.status==="waiting"||x.status==="paused")).length;const total=real+b.demo_people_waiting;return {...b,real_people_waiting:real,people_waiting:total,wait_minutes:total*b.service_minutes}});
  const enrichedTickets=tickets.map((t:{id:string;business_id:string;visitor_id:string|null;status:string;joined_at:string;ticket_number:number;people_ahead_at_join:number;estimated_wait_at_join:number;paused_at:string|null;paused_seconds:number;service_started_at:string|null;service_point:string|null})=>{
   const b=businesses.find((item:{id:string})=>item.id===t.business_id);
   const service=b?.service_minutes||12;
   const demoAhead=b?.is_demo?b.demo_people_waiting:0;
   const realAhead=counts.filter((item:{business_id:string;status:string;joined_at:string;ticket_number:number})=>item.business_id===t.business_id&&(item.joined_at<t.joined_at||(item.joined_at===t.joined_at&&Number(item.ticket_number)<Number(t.ticket_number)))).length;
   const peopleAhead=realAhead+demoAhead;
   const initialAhead=t.people_ahead_at_join>0?t.people_ahead_at_join:peopleAhead;
   const elapsedThrough=t.status==="paused"&&t.paused_at?new Date(t.paused_at).getTime():Date.now();
   const elapsed=Math.max(0,Math.floor((elapsedThrough-new Date(t.joined_at).getTime()-(t.paused_seconds||0)*1000)/60000));
   const estimatedAtJoin=t.estimated_wait_at_join>0?t.estimated_wait_at_join:Math.max(service,initialAhead*service);
   const positionProgress=initialAhead>0?((initialAhead-peopleAhead)/initialAhead)*100:0;
   const timeProgress=Math.min(100,(elapsed/estimatedAtJoin)*100);
   const progress=t.status==="waiting"?Math.max(0,Math.min(100,Math.max(positionProgress,timeProgress))):100;
   const positionRemaining=peopleAhead*service;
   const remaining=t.status==="waiting"?positionRemaining:0;
   const servingElsewhere=Boolean(t.visitor_id&&counts.some((item:{business_id:string;visitor_id:string|null;status:string})=>item.visitor_id===t.visitor_id&&item.business_id!==t.business_id&&item.status==="serving"));
   const serviceElapsed=t.status==="serving"&&t.service_started_at?Math.max(0,Math.floor((Date.now()-new Date(t.service_started_at).getTime())/60000)):0;
   const {visitor_id,...ticket}=t;
   return {...ticket,serving_elsewhere:servingElsewhere,service_elapsed_minutes:serviceElapsed,people_ahead:peopleAhead,elapsed_wait_minutes:elapsed,estimated_remaining_minutes:remaining,progress_percent:t.status==="waiting"?100-Math.round(progress):0};
  });
  return NextResponse.json({businesses:enriched,tickets:enrichedTickets},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return fail(e)}
}
export async function POST(request:NextRequest){
 try{
  const data=await request.json() as Record<string,unknown>;
  const value=(field:string)=>typeof data[field]==="string"?data[field] as string:"";
  let result, isBatch=false;
  if(data.action==="join_recommended"){
   const ids=Array.isArray(data.business_ids)?data.business_ids:[];
   const businessIds=ids.filter((id):id is string=>typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id));
   const customerName=value("customer_name").trim();
   if(!customerName||!value("visitor_id")||!businessIds.length||businessIds.length>5||businessIds.length!==ids.length) return fail(new Error("Revisa el nombre y los comercios seleccionados."),400);
   result=await rest("rpc/join_multiple_queues",{method:"POST",body:JSON.stringify({p_business_ids:businessIds,p_customer_name:customerName,p_source:"remote",p_visitor_id:value("visitor_id")})});
   isBatch=true;
  }else if(data.action==="join"){
   if(!value("customer_name").trim()||!value("visitor_id")||!value("business_id")) return fail(new Error("Completa tu nombre para tomar turno."),400);
   result=await rest("rpc/join_queue",{method:"POST",body:JSON.stringify({p_business_id:value("business_id"),p_customer_name:value("customer_name"),p_source:value("source")==="onsite"?"onsite":"remote",p_visitor_id:value("visitor_id")})});
  }else if(data.action==="reserve"){
   if(!value("ticket_id")||!value("visitor_id")) return fail(new Error("No encontré ese turno."),400);
   result=await rest("rpc/reserve_queue_ticket",{method:"POST",body:JSON.stringify({p_ticket_id:value("ticket_id"),p_visitor_id:value("visitor_id")})});
  }else if(data.action==="leave"){
   if(!value("ticket_id")||!value("visitor_id")) return fail(new Error("No encontré ese turno."),400);
   result=await rest("rpc/leave_queue",{method:"POST",body:JSON.stringify({p_ticket_id:value("ticket_id"),p_visitor_id:value("visitor_id")})});
  }else{
   if(!process.env.COLITA_MERCHANT_PIN||value("merchant_pin")!==process.env.COLITA_MERCHANT_PIN) return NextResponse.json({error:"Ingresa el código de comercio para gestionar turnos."},{status:401});
   if(data.action==="call_next") result=await rest("rpc/call_next_at_point",{method:"POST",body:JSON.stringify({p_business_id:value("business_id"),p_service_point:value("service_point")})});
   else if(data.action==="start"||data.action==="finish") result=await rest("rpc/merchant_update_ticket",{method:"POST",body:JSON.stringify({p_ticket_id:value("ticket_id"),p_status:data.action==="start"?"serving":"done",p_service_point:value("service_point")})});
   else return fail(new Error("Acción no reconocida."),400);
  }
  return NextResponse.json(isBatch?{tickets:result}:{ticket:result});
 }catch(e){return fail(e)}
}
