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
   ? await rest("queue_tickets?select=id,business_id,customer_name,source,status,ticket_number,joined_at,reserved_until&status=in.(waiting,called,reserved,serving)&order=joined_at.asc")
   : visitor ? await rest(`queue_tickets?select=id,business_id,customer_name,source,status,ticket_number,joined_at,reserved_until&visitor_id=eq.${encodeURIComponent(visitor)}&status=in.(waiting,called,reserved,serving)&order=joined_at.asc`) : [];
  const counts=await rest("queue_tickets?select=business_id,status&status=in.(waiting,called,reserved,serving)");
  const enriched=businesses.map((b:{id:string;service_minutes:number;demo_people_waiting:number;is_demo:boolean})=>{const real=counts.filter((x:{business_id:string;status:string})=>x.business_id===b.id&&x.status==="waiting").length;const total=real+b.demo_people_waiting;return {...b,real_people_waiting:real,people_waiting:total,wait_minutes:total*b.service_minutes}});
  return NextResponse.json({businesses:enriched,tickets},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return fail(e)}
}
export async function POST(request:NextRequest){
 try{
  const data=await request.json() as Record<string,string>;
  let result;
  if(data.action==="join"){
   if(!data.customer_name?.trim()||!data.visitor_id||!data.business_id) return fail(new Error("Completa tu nombre para tomar turno."),400);
   result=await rest("rpc/join_queue",{method:"POST",body:JSON.stringify({p_business_id:data.business_id,p_customer_name:data.customer_name,p_source:data.source==="onsite"?"onsite":"remote",p_visitor_id:data.visitor_id})});
  }else if(data.action==="reserve"){
   result=await rest("rpc/update_ticket",{method:"POST",body:JSON.stringify({p_ticket_id:data.ticket_id,p_status:"reserved",p_visitor_id:data.visitor_id})});
  }else{
   if(!process.env.COLITA_MERCHANT_PIN||data.merchant_pin!==process.env.COLITA_MERCHANT_PIN) return NextResponse.json({error:"Ingresa el código de comercio para gestionar turnos."},{status:401});
   if(data.action==="call_next") result=await rest("rpc/call_next",{method:"POST",body:JSON.stringify({p_business_id:data.business_id})});
   else if(data.action==="start"||data.action==="finish") result=await rest("rpc/update_ticket",{method:"POST",body:JSON.stringify({p_ticket_id:data.ticket_id,p_status:data.action==="start"?"serving":"done"})});
   else return fail(new Error("Acción no reconocida."),400);
  }
  return NextResponse.json({ticket:result});
 }catch(e){return fail(e)}
}
