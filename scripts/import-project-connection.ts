import {loadEnvConfig} from "@next/env";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {randomBytes} from "node:crypto";
import {parse} from "dotenv";
loadEnvConfig(process.cwd());
export async function importProjectConnection(options:{name:string;brand:string;siteUrl:string;targetPath:string;callerId:string;mediaStorage:"s3"|"mongodb";facts:string[]}){
 const targetPath=resolve(options.targetPath),file=resolve(targetPath,".env");
 const target={...parse(await readFile(file)),...parse(await readFile(resolve(targetPath,".env.local")).catch(()=>""))};
 const uri=target.MONGODB_URI||target.NEXT_PUBLIC_MONGODB_URI;if(!uri)throw new Error("The source project needs its own database connection");
 const {readStore,updateStore}=await import("../lib/store"),{configureProject}=await import("../lib/projects"),{testConnection}=await import("../lib/connections");
 const current=await readStore({hydrateImages:false}),existing=current.projects.find(project=>project.name===options.name);
 const endpoint=target.MEDIA_S3_ENDPOINT||target.S3_ENDPOINT;
 const storage=options.mediaStorage==="s3"?{bucket:target.MEDIA_S3_BUCKET||target.S3_BUCKET,region:target.MEDIA_S3_REGION||target.S3_REGION||(endpoint?"us-east-1":"eu-west-2"),endpoint,accessKeyId:target.MEDIA_S3_ACCESS_KEY_ID||target.ACCESS_KEY_ID,secretAccessKey:target.MEDIA_S3_SECRET_ACCESS_KEY||target.SECRET_ACCESS_KEY,keyPrefix:target.MEDIA_S3_PREFIX||target.S3_PREFIX||"",forcePathStyle:target.MEDIA_S3_FORCE_PATH_STYLE==="true",mode:target.MEDIA_S3_DELIVERY_MODE||(endpoint?"proxy":"public")}:undefined;
 const project=configureProject({name:options.name,brand:options.brand,siteUrl:options.siteUrl,language:"English (UK)",databaseUri:uri,collectionName:"blogs",mediaStorage:options.mediaStorage,storage,telegramEnabled:true,publicationTimezone:"Europe/London",publicationTime:"09:00",approvedFacts:options.facts,publisher:{adapter:"successvan-mongodb",enabled:true,destination:options.name+" · blogs"}},existing);
 await testConnection(project);
 const reset=process.argv.includes("--reset-dashboard");
 if(reset){await mkdir(".data/backups",{recursive:true});await writeFile(".data/backups/before-project-import-"+Date.now()+".json",JSON.stringify(await readStore()),{mode:0o600});}
 await updateStore(data=>{if(reset){data.projects=[project];data.jobs=[];}else{const index=data.projects.findIndex(item=>item.id===project.id);if(index>=0)data.projects[index]=project;else data.projects.push(project);}},{hydrateImages:false});
 const {saveDirectCaller,hashCallerSecret}=await import("../lib/caller-auth");
 const secret=target.BLOG_GENERATOR_CALLER_SECRET||randomBytes(32).toString("base64url");
 await saveDirectCaller(options.callerId,hashCallerSecret(secret),[project.id]);
 let text=await readFile(file,"utf8");
 for(const [key,value] of Object.entries({BLOG_GENERATOR_URL:process.env.APP_URL||"http://localhost:3001",BLOG_GENERATOR_CALLER_ID:options.callerId,BLOG_GENERATOR_CALLER_SECRET:secret,BLOG_GENERATOR_PROJECT_ID:project.id})){
  const line=key+"="+JSON.stringify(value),pattern=new RegExp("^"+key+"=.*$","m");text=pattern.test(text)?text.replace(pattern,()=>line):text.trimEnd()+"\n"+line+"\n";
 }
 await writeFile(file,text,{mode:0o600});
 console.log(JSON.stringify({configured:true,project:project.name,connectionStored:"encrypted central database",callerStored:"hashed central database",serviceEnvironmentChanged:false}));
 process.exit(0);
}
