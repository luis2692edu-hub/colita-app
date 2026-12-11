import { NextRequest, NextResponse } from "next/server";
export const dynamic="force-dynamic";

export async function POST(request:NextRequest){
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return NextResponse.json({error:"Configura Supabase para pedirle a Colita tu ruta."},{status:503});
 try{
  const body=await request.json() as Record<string,unknown>;
  const chatMode=body.mode==="chat";
  const requestText=chatMode?body.message:body.plan;
  if(typeof requestText!=="string"||!requestText.trim())return NextResponse.json({error:"Cuéntame qué necesitas hacer hoy."},{status:400});
  const history=Array.isArray(body.history)?body.history.filter((entry):entry is {role:"user"|"assistant";content:string}=>typeof entry==="object"&&entry!==null&&"role" in entry&&"content" in entry&&((entry as {role:unknown}).role==="user"||(entry as {role:unknown}).role==="assistant")&&typeof (entry as {content:unknown}).content==="string").slice(-8):[];
  const payload=chatMode?{mode:"chat",message:requestText.slice(0,1200),history}: {plan:requestText.slice(0,1200)};
  const response=await fetch(`${url.replace(/\/$/,"")}/functions/v1/colita-planner`,{method:"POST",headers:{apikey:key,"x-colita-internal":key,"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store"});
  const data=await response.json();
  return NextResponse.json(data,{status:response.status});
 }catch{return NextResponse.json({error:"No logré conectar con tu planificador. Intenta de nuevo."},{status:502})}
}
