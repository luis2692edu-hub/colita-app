import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-colita-internal","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
type QueueContext = {business_id:string;name:string;category:string;location:string;estimated_total_wait_minutes:number;service_minutes_per_person:number;people_ahead:number;registered_waiting_tickets:number;simulated_people_waiting:number;is_demo:boolean;has_my_ticket:boolean};
type PlanStop = {business_id:string;name:string;wait_minutes:number;people_ahead:number;registered_waiting_tickets:number;simulated_people_waiting:number;service_minutes_per_person:number;is_demo:boolean};
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try{
  const legacyKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const secretKeys=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}");
  const allowedKeys=[legacyKey,...Object.values(secretKeys)].filter((value):value is string=>typeof value==="string");
  if(!allowedKeys.includes(req.headers.get("x-colita-internal")||""))return new Response(JSON.stringify({error:"No autorizado."}),{status:401,headers:cors});
  const input=await req.json() as Record<string,unknown>;
  const chatMode=input.mode==="chat";
  const plan=chatMode?input.message:input.plan;
  if(typeof plan!=="string"||!plan.trim())return new Response(JSON.stringify({error:"Cuéntame qué necesitas hacer hoy."}),{status:400,headers:cors});
  const history=Array.isArray(input.history)?input.history.filter((entry):entry is {role:"user"|"assistant";content:string}=>typeof entry==="object"&&entry!==null&&"role" in entry&&"content" in entry&&((entry as {role:unknown}).role==="user"||(entry as {role:unknown}).role==="assistant")&&typeof (entry as {content:unknown}).content==="string").slice(-8).map(entry=>({role:entry.role,content:entry.content.slice(0,500)})):[];
  const url=Deno.env.get("SUPABASE_URL")!,key=legacyKey!;
  const [businessResponse,ticketResponse]=await Promise.all([
   fetch(`${url}/rest/v1/businesses?select=id,name,category,location,service_minutes,is_open,is_demo,demo_people_waiting&is_open=eq.true`,{headers:{apikey:key,Authorization:`Bearer ${key}`}}),
   fetch(`${url}/rest/v1/queue_tickets?select=business_id,status,reserved_until&status=in.(waiting,called,reserved,serving,paused)`,{headers:{apikey:key,Authorization:`Bearer ${key}`}})
  ]);
  const businesses=await businessResponse.json(),tickets=await ticketResponse.json();
  if(!businessResponse.ok||!ticketResponse.ok)throw new Error("No pude consultar las filas en vivo.");
  const context:QueueContext[]=businesses.map((b:{id:string;name:string;category:string;location:string;service_minutes:number;is_demo:boolean;demo_people_waiting:number})=>{const registered=tickets.filter((t:{business_id:string;status:string})=>t.business_id===b.id&&(t.status==="waiting"||t.status==="paused")).length;const simulated=Number(b.demo_people_waiting)||0;const peopleAhead=registered+simulated;return {business_id:b.id,name:b.name,category:b.category,location:b.location,estimated_total_wait_minutes:peopleAhead*b.service_minutes,service_minutes_per_person:b.service_minutes,people_ahead:peopleAhead,registered_waiting_tickets:registered,simulated_people_waiting:simulated,is_demo:b.is_demo,has_my_ticket:tickets.some((t:{business_id:string})=>t.business_id===b.id)}});
  const toStops=(items:unknown[]):PlanStop[]=>{const seen=new Set<string>();return items.map((item)=>{const businessId=typeof item==="string"?context.find(b=>b.name===item)?.business_id:typeof item==="object"&&item!==null&&"business_id" in item?String((item as {business_id:unknown}).business_id):"";const match=context.find(b=>b.business_id===businessId);if(!match||seen.has(match.business_id))return null;seen.add(match.business_id);return {business_id:match.business_id,name:match.name,wait_minutes:match.estimated_total_wait_minutes,people_ahead:match.people_ahead,registered_waiting_tickets:match.registered_waiting_tickets,simulated_people_waiting:match.simulated_people_waiting,service_minutes_per_person:match.service_minutes_per_person,is_demo:match.is_demo}}).filter((item):item is PlanStop=>item!==null).slice(0,5)};
  const apiKey=Deno.env.get("OPENAI_API_KEY");
  if(apiKey){
   const system=chatMode?"Eres Colita, una compañera amable y conversacional de El Salvador. Habla en español natural, con respuestas breves y cálidas. Ayuda a organizar recados usando únicamente los comercios disponibles y sus filas actuales. Devuelve solo JSON con reply (respuesta conversacional), summary (resumen breve), order (máximo 5 objetos con el business_id exacto de las paradas sugeridas y en orden), y tip (consejo breve). Si la persona solo conversa o pregunta algo que no requiere visitar un local, devuelve order vacío. No inventes comercios, horarios ni datos. IMPORTANTE: simulated_people_waiting es un número de PERSONAS simuladas, nunca minutos. people_ahead es la cantidad de personas delante; estimated_total_wait_minutes es el tiempo TOTAL estimado en minutos, calculado como people_ahead × service_minutes_per_person. No confundas cantidad de personas con duración. Si is_demo=true o hay personas simuladas, aclara que esa ocupación es de muestra. Nunca afirmes que creaste un ticket: la persona debe revisar y confirmar en la app." : "Eres Colita, asistente amable para organizar visitas y reducir esperas. Responde en español y en JSON con summary (string corto), order (array de objetos con business_id exacto y en el orden recomendado, máximo 5) y tip (consejo breve). Recomienda solo comercios que correspondan a las actividades solicitadas y nunca inventes comercios u horarios. Prioriza que la espera ocurra mientras la persona puede estar en otra visita. Si no hay comercio para una actividad, dilo en tip. simulated_people_waiting es cantidad de PERSONAS simuladas, no minutos; estimated_total_wait_minutes es la espera total estimada en minutos para todas las personas delante. No confundas estos campos. Las ocupaciones de muestra no son ocupación real.";
   const messages=[{role:"system",content:system},...history,{role:"user",content:JSON.stringify({message:plan.slice(0,1200),live_commerces:context})}];
   const ai=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4.1-mini",temperature:.35,response_format:{type:"json_object"},messages})});
   if(ai.ok){const data=await ai.json();const parsed=JSON.parse(data.choices[0].message.content);const order=toStops(Array.isArray(parsed.order)?parsed.order:[]);const details=order.map(stop=>`${stop.name}: ${stop.wait_minutes} minutos de espera total estimada para ${stop.people_ahead} personas delante (${stop.registered_waiting_tickets} turnos registrados${stop.simulated_people_waiting?` y ${stop.simulated_people_waiting} personas simuladas`:""}; ${stop.service_minutes_per_person} min por servicio)`).join(". ");const summary=order.length?`Espera total estimada: ${order[0].wait_minutes} min para ${order[0].people_ahead} personas delante.`:typeof parsed.summary==="string"?parsed.summary:"Organicé tus visitas.";const tip=order.length?"La espera total se estima con las personas delante y el tiempo promedio por servicio. La ocupación de muestra es simulada.":typeof parsed.tip==="string"?parsed.tip:"Revisa los tiempos antes de salir.";const reply=order.length?`¡Claro! Te recomiendo ${order.map(stop=>stop.name).join(" y ")}. ${details}. Revisa la ruta y confirma si quieres tomar los turnos.`:typeof parsed.reply==="string"?parsed.reply:summary;return new Response(JSON.stringify(chatMode?{reply,summary,order,tip}:{summary,order,tip}),{headers:cors})}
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
  const ordered=intents.map(intent=>[...context].filter(b=>b.category===intent.category).sort((a,b)=>a.estimated_total_wait_minutes-b.estimated_total_wait_minutes)[0]).filter(Boolean);
  const order=toStops(ordered);
  const summary=order.length?"Organicé las visitas que pediste según las filas disponibles.":"No encontré un comercio del catálogo para esa solicitud.";
  const tip=order.length?"La espera total se estima con las personas delante y el tiempo promedio por servicio. La ocupación de muestra es simulada.":"Prueba indicando servicios como banco, farmacia, almuerzo, panadería o telefonía.";
  const details=order.map(stop=>`${stop.name}: ${stop.wait_minutes} minutos de espera total estimada para ${stop.people_ahead} personas delante (${stop.registered_waiting_tickets} turnos registrados${stop.simulated_people_waiting?` y ${stop.simulated_people_waiting} personas simuladas`:""}; ${stop.service_minutes_per_person} min por servicio)`).join(". ");
  const reply=order.length?`¡Claro! Te recomiendo ${order.map(stop=>stop.name).join(" y ")}. ${details}. Revisa la ruta y confirma si quieres tomar los turnos.`:"¡Claro! Cuéntame qué recados tienes y buscaré opciones en el catálogo. Puedo ayudarte con banco, farmacia, almuerzo, supermercado, panadería, café, telefonía o salón de belleza.";
  return new Response(JSON.stringify(chatMode?{reply,summary,order,tip}:{summary,order,tip}),{headers:cors});
 }catch(e){return new Response(JSON.stringify({error:e instanceof Error?e.message:"No pude organizar tu día."}),{status:500,headers:cors})}
});
