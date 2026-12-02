import {createHash} from "node:crypto";
import {encryptProjectSecret,decryptProjectSecret} from "./project-secrets";
import {encryptStorage,savedProjectStorage,validateStorage} from "./storage-settings";
import {destinationFingerprint} from "./destination";
import {hashCallerSecret} from "./caller-auth";
import type {StoreData} from "./types";
function json(value:string|undefined,fallback:unknown){
 if(!value)return fallback;
 try{return JSON.parse(value);}catch{return JSON.parse(value.replace(/\\"/g,'"'));}
}
export function migrateProjectConfiguration(data:StoreData,env:Record<string,string|undefined>){
 const remove=new Set<string>(["BLOG_GENERATOR_CALLERS_JSON","LOCAL_SITE_ORIGINS_JSON","LOCAL_RESEARCH_ORIGINS_JSON"]);
 for(const name of Object.keys(env))if(/^(?:SUCCESS_VAN|CHEETAH_NOVA|BEATMARKET|DNH)_/.test(name))remove.add(name);
 const origins=json(env.LOCAL_SITE_ORIGINS_JSON,{}) as Record<string,string>;
 const allowed=json(env.LOCAL_RESEARCH_ORIGINS_JSON,[]) as string[];
 let databases=0,buckets=0;
 for(const project of data.projects){
  const c=project.connection||{},uri=c.uriEnv?env[c.uriEnv]:c.uriEncrypted?decryptProjectSecret(c.uriEncrypted):undefined;
  const oldFingerprint=uri?createHash("sha256").update(JSON.stringify({uri:uri.replace(/(mongodb(?:\+srv)?:\/\/)[^/@]*@/,"$1"),databaseName:c.databaseName,collectionName:c.collectionName||"blogs",adapter:project.publisher.adapter})).digest("hex"):undefined;
  if(c.uriEnv){remove.add(c.uriEnv);if(!uri)throw new Error("Missing legacy database connection for "+project.name);if(!c.uriEncrypted){c.uriEncrypted=encryptProjectSecret(uri);databases++;}}
  if(c.storageEnvPrefix){
   const prefix=c.storageEnvPrefix+"_";
   for(const name of Object.keys(env))if(name.startsWith(prefix))remove.add(name);
   if(!c.storageEncrypted&&env[prefix+"S3_BUCKET"]&&env[prefix+"ACCESS_KEY_ID"]&&env[prefix+"SECRET_ACCESS_KEY"]){
    const endpoint=env[prefix+"S3_ENDPOINT"];
    c.storageEncrypted=encryptStorage(validateStorage({bucket:env[prefix+"S3_BUCKET"],accessKeyId:env[prefix+"ACCESS_KEY_ID"],secretAccessKey:env[prefix+"SECRET_ACCESS_KEY"],endpoint,region:env[prefix+"S3_REGION"]||(endpoint?"us-east-1":"eu-west-2"),keyPrefix:env[prefix+"S3_PREFIX"]||"",forcePathStyle:env[prefix+"S3_FORCE_PATH_STYLE"]==="true",mode:env[prefix+"S3_DELIVERY_MODE"]||(endpoint?"proxy":"public"),publicBase:env[prefix+"S3_PUBLIC_BASE_URL"]}));buckets++;
   }
  }
  const origin=new URL(project.siteUrl).origin;
  if(origins[project.id]===origin||allowed.includes(origin))c.localResearchAllowed=true;
  delete c.uriEnv;delete c.storageEnvPrefix;project.connection=c;
  if(uri&&c.uriEncrypted&&decryptProjectSecret(c.uriEncrypted)!==uri)throw new Error("Database migration verification failed");
  if(c.storageEncrypted)savedProjectStorage(project);
  if(oldFingerprint){
   const next=destinationFingerprint(project);
   for(const job of data.jobs)if(job.projectId===project.id&&job.publication.destinationFingerprint===oldFingerprint)job.publication.destinationFingerprint=next;
  }
 }
 const registry=json(env.BLOG_GENERATOR_CALLERS_JSON,{}) as Record<string,{secret?:string;projectIds?:string[]}>;
 const ids=new Set(data.projects.map(project=>project.id));
 const callers=Object.entries(registry).filter(([id,row])=>/^[a-z0-9][a-z0-9-]{1,63}$/.test(id)&&typeof row.secret==="string"&&Array.isArray(row.projectIds)).map(([id,row])=>({id,secretHash:hashCallerSecret(row.secret!),projectIds:row.projectIds!.filter(id=>ids.has(id)),enabled:true})).filter(row=>row.projectIds.length);
 return {databases,buckets,removeKeys:[...remove],callers};
}
