import {NextRequest,NextResponse} from "next/server";
import {isAdmin} from "@/lib/auth";
import {readStore} from "@/lib/store";
import {publicProject} from "@/lib/connections";
import {generationProvider} from "@/lib/providers";
import {refreshSiteKnowledge} from "@/lib/site-intelligence";
export const maxDuration=300;
export async function GET(req:NextRequest,{params}:{params:Promise<{id:string}>}){
  if(!isAdmin(req))return NextResponse.json({error:"Unauthorized"},{status:401});
  const {id}=await params,project=(await readStore({hydrateImages:false})).projects.find(item=>item.id===id);
  if(!project)return NextResponse.json({error:"Project not found"},{status:404});
  return NextResponse.json({knowledge:publicProject(project).siteKnowledge,settings:project.siteIntelligence},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){
  if(!isAdmin(req))return NextResponse.json({error:"Unauthorized"},{status:401});
  try{
    const {id}=await params,project=(await readStore({hydrateImages:false})).projects.find(item=>item.id===id);
    if(!project)return NextResponse.json({error:"Project not found"},{status:404});
    const updated=await refreshSiteKnowledge(project,generationProvider(project,true),{force:true});
    return NextResponse.json({project:publicProject(updated)},{headers:{"Cache-Control":"no-store"}});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Site analysis failed"},{status:400});}
}
