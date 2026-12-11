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
   fetch(`${url}/rest/v1/businesses?select=id,name,category,location,service_minutes,is_open,is_demo,demo_people_waiting&is_open=eq.true`,{headers:{apikey:key,Authorization:`Bearer ${key}`}}),
   fetch(`${url}/rest/v1/queue_tickets?select=business_id,status,reserved_until&status=in.(waiting,called,reserved,serving)`,{headers:{apikey:key,Authorization:`Bearer ${key}`}})
  ]);
  const businesses=await businessResponse.json(),tickets=await ticketResponse.json();
  if(!businessResponse.ok||!ticketResponse.ok)throw new Error("No pude consultar las filas en vivo.");
  const context=businesses.map((b:{id:string;name:string;category:string;location:string;service_minutes:number;is_demo:boolean;demo_people_waiting:number})=>{const real=tickets.filter((t:{business_id:string;status:string})=>t.business_id===b.id&&t.status==="waiting").length;const total=real+b.demo_people_waiting;return {business_id:b.id,name:b.name,category:b.category,location:b.location,wait_minutes:total*b.service_minutes,service_minutes:b.service_minutes,people_waiting:total,simulated_waiting:b.demo_people_waiting,is_demo:b.is_demo,has_my_ticket:tickets.some((t:{business_id:string})=>t.business_id===b.id)}});
  const toStops=(items:unknown[])=>{const seen=new Set<string>();return items.map((item)=>{const businessId=typeof item==="string"?context.find((b:{business_id:string;name:string})=>b.name===item)?.business_id:typeof item==="object"&&item!==null&&"business_id" in item?String((item as {business_id:unknown}).business_id):"";const match=context.find((b:{business_id:string})=>b.business_id===businessId);if(!match||seen.has(match.business_id))return null;seen.add(match.business_id);return {business_id:match.business_id,name:match.name,wait_minutes:match.wait_minutes,is_demo:match.is_demo}}).filter((item):item is {business_id:string;name:string;wait_minutes:number;is_demo:boolean}=>item!==null).slice(0,5)};
  const apiKey=Deno.env.get("OPENAI_API_KEY");
  if(apiKey){
   const ai=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4.1-mini",temperature:.25,response_format:{type:"json_object"},messages:[{role:"system",content:"Eres Colita, asistente amable para organizar visitas y reducir esperas. Responde en español y en JSON con summary (string corto), order (array de objetos con business_id exacto y en el orden recomendado, máximo 5) y tip (consejo breve). Recomienda solo comercios que correspondan a las actividades solicitadas y nunca inventes comercios u horarios. Prioriza que la espera ocurra mientras la persona puede estar en otra visita. Si no hay comercio para una actividad, dilo en tip. Las cifras de is_demo=true son simuladas: no las presentes como ocupación real."},{role:"user",content:JSON.stringify({plan:plan.slice(0,800),live_commerces:context})}]})});
   if(ai.ok){const data=await ai.json();const parsed=JSON.parse(data.choices[0].message.content);const order=toStops(Array.isArray(parsed.order)?parsed.order:[]);return new Response(JSON.stringify({summary:typeof parsed.summary==="string"?parsed.summary:"Organicé tus visitas.",order,tip:typeof parsed.tip==="string"?parsed.tip:"Revisa los tiempos antes de salir."}),{headers:cors})}
  }
  const normalizedPlan=plan.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const intents=[
   {category:"Banco",terms:["banco","agencia","financ"]},
   {category:"Farmacia",terms:["farmacia","medicina","medicamento","receta"]},
   {category:"Restaurante",terms:["restaurante","almorz","comer ","comida","pollo","cena"]},
   {category:"Supermercado",terms:["supermercado","super selectos","viveres"]},
   {category:"Panadería",terms:["panaderia","pan dulce","comprar pan"]},
   {category:"Cafetería",terms:["cafeteria","cafe","desayuno","merienda"]},
   {category:"Telefonía",terms:["telefonia","tigo","recarga","telefono","chip"]},
   {category:"Salón de belleza",terms:["peluqueria","salon","corte de pelo","belleza","manicure"]},
  ].map(intent=>({...intent,index:Math.min(...intent.terms.map(term=>normalizedPlan.indexOf(term)).filter(index=>index>=0))})).filter(intent=>intent.index>=0).sort((a,b)=>a.index-b.index);
  const ordered=intents.map(intent=>[...context].filter((b:{category:string})=>b.category===intent.category).sort((a:{wait_minutes:number},b:{wait_minutes:number})=>a.wait_minutes-b.wait_minutes)[0]).filter(Boolean);
  const order=toStops(ordered);
  return new Response(JSON.stringify({summary:order.length?"Organicé las visitas que pediste según las filas disponibles.":"No encontré un comercio del catálogo para esa solicitud.",order,tip:order.length?"Estos datos son de muestra. Revisa los comercios y confirma antes de tomar los turnos.":"Prueba indicando servicios como banco, farmacia, almuerzo, panadería o telefonía."}),{headers:cors});
 }catch(e){return new Response(JSON.stringify({error:e instanceof Error?e.message:"No pude organizar tu día."}),{status:500,headers:cors})}
});
