import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { verifyPreviewToken } from "@/lib/preview-token";
import { centralDatabase, usesMongo } from "@/lib/mongo";
import type {GeneratedImage} from "@/lib/types";
import { readStore } from "@/lib/store";
export async function GET(req:NextRequest,{params}:{params:Promise<{id:string;imageId:string}>}){
  const {id,imageId}=await params;
  if(!isAdmin(req)&&!verifyPreviewToken(id,req.nextUrl.searchParams.get("token")||""))return new NextResponse(null,{status:404});
  let image:GeneratedImage|undefined;
  if(usesMongo()) {
    const db=await centralDatabase();
    const job=await db.collection<{_id:string;images:GeneratedImage[]}>("jobs").findOne({_id:id},{projection:{images:1}});
    image=job?.images.find(image=>image.id===imageId);
    if(image?.assetId && !image.data) {
      const asset=await db.collection<{_id:string;data:string}>("assets").findOne({_id:image.assetId});
      if(asset)image={...image,data:asset.data};else image=undefined;
    }
  } else image=(await readStore()).jobs.find(job=>job.id===id)?.images.find(image=>image.id===imageId);
  if(!image)return new NextResponse(null,{status:404});
  const bytes=Buffer.from(image.data,image.encoding==="base64"?"base64":"utf8");
  return new NextResponse(bytes,{headers:{"Content-Type":image.mimeType,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}});
}
