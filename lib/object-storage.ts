import {createHash} from "node:crypto";
import {ObjectId,type Db} from "mongodb";
import {HeadBucketCommand,PutObjectCommand,S3Client,type S3ClientConfig} from "@aws-sdk/client-s3";
import {destinationDatabase} from "./connections";
import {savedProjectStorage} from "./storage-settings";
import type {BlogDocument,GenerationJob,ProjectProfile} from "./types";
export function projectObjectStorage(project:ProjectProfile){
 const saved=savedProjectStorage(project);
 if(!saved)throw new Error("Enter this project's bucket settings in the dashboard");
 return saved;
}
export async function testProjectStorage(project:ProjectProfile,createClient:(options:S3ClientConfig)=>S3Client=options=>new S3Client(options)){
 const s=projectObjectStorage(project),client=createClient({region:s.region,endpoint:s.endpoint,forcePathStyle:s.forcePathStyle,credentials:{accessKeyId:s.accessKeyId,secretAccessKey:s.secretAccessKey},requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED",requestHandler:{requestTimeout:12000,connectionTimeout:5000},maxAttempts:1});
 try{await client.send(new HeadBucketCommand({Bucket:s.bucket}),{abortSignal:AbortSignal.timeout(15000)});return {ok:true,bucket:s.bucket,endpoint:s.endpoint||"Amazon S3",region:s.region};}
 catch{throw new Error("Unable to reach this bucket. Check the endpoint, bucket name and access permissions.");}finally{client.destroy();}
}
export async function uploadObjectMedia(project:ProjectProfile,job:GenerationJob,database?:Db,createClient:(options:S3ClientConfig)=>S3Client=options=>new S3Client(options)):Promise<BlogDocument["media"]>{
 const storage=projectObjectStorage(project);
 const db=storage.mode==="proxy"?(database||await destinationDatabase(project)):undefined;
 const client=createClient({
  region:storage.region,endpoint:storage.endpoint,forcePathStyle:storage.forcePathStyle,
  credentials:{accessKeyId:storage.accessKeyId,secretAccessKey:storage.secretAccessKey},
  requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED",
  requestHandler:{requestTimeout:20_000,connectionTimeout:5000},maxAttempts:2,
 });
 try{
  const mediaLibrary:BlogDocument["media"]["mediaLibrary"]=[];
  for(const image of job.images.filter(image=>image.mimeType!=="image/svg+xml")){
   const extension=image.mimeType.split("/")[1];
   const s3Key=(storage.keyPrefix?storage.keyPrefix+"/":"")+"blog-images/generator/"+project.id+"/"+job.id+"/"+image.id+"."+extension;
   const bytes=Buffer.from(image.data,"base64");
   if(!bytes.length||bytes.length>10_000_000)throw new Error("Image exceeds object-storage size bounds");
   await client.send(new PutObjectCommand({Bucket:storage.bucket,Key:s3Key,Body:bytes,ContentType:image.mimeType,CacheControl:storage.mode==="proxy"?"private, max-age=300":"public, max-age=31536000, immutable"}));
   let url:string;
   if(db){
    const id=new ObjectId(createHash("sha256").update(project.id+":"+job.id+":"+image.id).digest("hex").slice(0,24));
    await db.collection("blog_media").updateOne({_id:id},{$setOnInsert:{generatorProjectId:project.id,generatorJobId:job.id,mimeType:image.mimeType,storageDriver:"s3",storageKey:s3Key,bucket:storage.bucket,size:bytes.length,alt:image.alt,createdAt:new Date()}},{upsert:true});
    url=new URL("/api/blog/media/"+id.toHexString(),project.siteUrl).href;
   }else{
    const base=storage.publicBase||"https://"+storage.bucket+".s3."+storage.region+".amazonaws.com";
    url=base.replace(/\/$/,"")+"/"+s3Key.split("/").map(encodeURIComponent).join("/");
   }
   mediaLibrary.push({id:image.id,type:"image",url,s3Key,alt:image.alt,caption:image.caption||"",filename:image.filename,size:bytes.length});
  }
  return {featuredImage:mediaLibrary[0]?.url||"",mediaLibrary};
 }catch(error){
  if(error instanceof Error&&/^(?:Configure|Choose|Image exceeds)/.test(error.message))throw error;
  throw new Error("Image upload failed. Check this project's object-storage endpoint, credentials and bucket permissions.");
 }finally{client.destroy();}
}
