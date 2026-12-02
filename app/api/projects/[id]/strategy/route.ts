import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { readStore } from "@/lib/store";
import { localStrategy } from "@/lib/editorial";
import { generationProvider } from "@/lib/providers";
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){
  if(!isAdmin(req))return NextResponse.json({error:"Unauthorized"},{status:401});
  try {
    const {id}=await params,body=await req.json().catch(()=>({}));
    const project=(await readStore()).projects.find(project=>project.id===id);
    if(!project)return NextResponse.json({error:"Project not found"},{status:404});
    const provider=body.useOpenAI===true?generationProvider(project,true):undefined;
    if(provider?.suggestStrategy)return NextResponse.json({editorial:await provider.suggestStrategy(project),source:"openai"});
    return NextResponse.json({editorial:localStrategy(project),source:"local"});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Unable to suggest an editorial strategy"},{status:400});}
}
