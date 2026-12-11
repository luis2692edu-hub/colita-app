import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-colita-internal","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try{
  const legacyKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secretKeys=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}");
  const allowedKeys=[legacyKey,...Object.values(secretKeys)].filter((value):value is string=>typeof value==="string");
  if(!allowedKeys.includes(req.headers.get("x-colita-internal")||""))return new Response(JSON.stringify({error:"No autorizado."}),{status:401,headers:cors});
  const {plan}=await req.json();
  if(typeof plan!=="string"||!plan.trim())return new Response(JSON.stringify({error:"Cuéntame qué quieres hacer hoy."}),{status:400,headers:cors});
  const url=Deno.env.get("SUPABASE_URL")!,key=legacyKey!;
  const [businessResponse,ticketResponse]=await Promise.all([
   fetch(`${url}/rest/v1/businesses?select=id,name,category,location,wait_minutes,service_minutes,people_waiting,is_open&is_open=eq.true`,{headers:{apikey:key,Authorization:`Bearer ${key}`}}),
   fetch(`${url}/rest/v1/queue_tickets?select=business_id,status,reserved_until&status=in.(waiting,called,reserved,serving)`,{headers:{apikey:key,Authorization:`Bearer ${key}`}})
  ]);
  const businesses=await businessResponse.json(),tickets=await ticketResponse.json();
  if(!businessResponse.ok||!ticketResponse.ok)throw new Error("No pude consultar las filas en vivo.");
  const context=businesses.map((b:{id:string;name:string;category:string;location:string;wait_minutes:number;service_minutes:number;people_waiting:number})=>({name:b.name,category:b.category,location:b.location,wait_minutes:b.wait_minutes,service_minutes:b.service_minutes,people_waiting:b.people_waiting,has_my_ticket:tickets.some((t:{business_id:string})=>t.business_id===b.id)}));
  const apiKey=Deno.env.get("OPENAI_API_KEY");
  if(apiKey){
   const ai=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4.1-mini",temperature:.25,response_format:{type:"json_object"},messages:[{role:"system",content:"Eres Colita, asistente amable para organizar visitas y reducir esperas. Responde en español y en JSON con summary (string corto), order (array de strings con las paradas en orden, máximo 5) y tip (consejo breve). Prioriza que la espera ocurra mientras la persona puede estar en otra visita. Usa solo los comercios y minutos provistos; no inventes horarios."},{role:"user",content:JSON.stringify({plan:plan.slice(0,800),live_commerces:context})}]})});
   if(ai.ok){const data=await ai.json();const parsed=JSON.parse(data.choices[0].message.content);return new Response(JSON.stringify(parsed),{headers:cors})}
  }
  const ordered=[...businesses].sort((a:{wait_minutes:number},b:{wait_minutes:number})=>a.wait_minutes-b.wait_minutes);
  const names=ordered.map((b:{name:string;wait_minutes:number})=>`${b.name} (${b.wait_minutes} min)`);
  return new Response(JSON.stringify({summary:"Empecemos por la fila más corta y deja las esperas largas para el final.",order:names.slice(0,3),tip:"Los tiempos son estimados y se actualizan con el movimiento de cada comercio."}),{headers:cors});
 }catch(e){return new Response(JSON.stringify({error:e instanceof Error?e.message:"No pude organizar tu día."}),{status:500,headers:cors})}
});
