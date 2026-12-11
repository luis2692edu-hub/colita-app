import { NextRequest, NextResponse } from "next/server";
export const dynamic="force-dynamic";

export async function POST(request:NextRequest){
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return NextResponse.json({error:"Configura Supabase para pedirle a Colita tu ruta."},{status:503});
 try{
  const {plan}=await request.json() as {plan:string};
  if(!plan?.trim())return NextResponse.json({error:"Cuéntame qué quieres hacer hoy."},{status:400});
  const response=await fetch(`${url.replace(/\/$/,"")}/functions/v1/colita-planner`,{method:"POST",headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify({plan}),cache:"no-store"});
  const data=await response.json();
  return NextResponse.json(data,{status:response.status});
 }catch{return NextResponse.json({error:"No logré conectar con tu planificador. Intenta de nuevo."},{status:502})}
}
