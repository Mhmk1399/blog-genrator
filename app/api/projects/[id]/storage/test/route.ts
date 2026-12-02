import {NextRequest,NextResponse} from "next/server";
import {isAdmin} from "@/lib/auth";
import {readStore} from "@/lib/store";
import {testProjectStorage} from "@/lib/object-storage";
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!isAdmin(req))return NextResponse.json({error:"Unauthorized"},{status:401});
 try{
  const {id}=await params,project=(await readStore({hydrateImages:false})).projects.find(item=>item.id===id);
  if(!project)return NextResponse.json({error:"Project not found"},{status:404});
  return NextResponse.json(await testProjectStorage(project),{headers:{"Cache-Control":"no-store"}});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Bucket connection test failed"},{status:400});}
}
