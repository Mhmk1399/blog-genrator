import {decryptProjectSecret,encryptProjectSecret} from "./project-secrets";
import type {ObjectStorageSettings,ProjectProfile} from "./types";
function field(value:unknown,fallback="",max=2000){
 if(value===undefined)return fallback;
 if(typeof value!=="string"||value.length>max)throw new Error("Invalid object-storage field");
 return value.trim();
}
export function validateStorage(value:unknown,previous?:ObjectStorageSettings):ObjectStorageSettings{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Enter this project's bucket settings");
 const input=value as Record<string,unknown>,endpoint=field(input.endpoint,previous?.endpoint);
 if(endpoint){const url=new URL(endpoint);if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error("Enter a valid object-storage endpoint");}
 const bucket=field(input.bucket,previous?.bucket),region=field(input.region,previous?.region||"us-east-1",100)||"us-east-1";
 const accessKeyId=field(input.accessKeyId,"",2000)||previous?.accessKeyId||"",secretAccessKey=field(input.secretAccessKey,"",5000)||previous?.secretAccessKey||"";
 if(!bucket||bucket.length>255||/[\s/\\]/.test(bucket))throw new Error("Enter the bucket name");
 if(!accessKeyId||!secretAccessKey)throw new Error("Enter the bucket access key and secret key");
 if(!/^[a-zA-Z0-9-]{1,100}$/.test(region))throw new Error("Enter a valid bucket region");
 const keyPrefix=field(input.keyPrefix,previous?.keyPrefix||"",200).replace(/^\/+|\/+$/g,"");
 if(keyPrefix&&(!/^[a-zA-Z0-9/_-]+$/.test(keyPrefix)||keyPrefix.includes("..")))throw new Error("Enter a valid object prefix");
 const mode=input.mode??previous?.mode??"proxy";
 if(mode!=="proxy"&&mode!=="public")throw new Error("Choose private proxy or public image delivery");
 const publicBase=field(input.publicBase,previous?.publicBase);
 if(publicBase){const url=new URL(publicBase);if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error("Enter a valid public media URL");}
 if(mode==="public"&&endpoint&&!publicBase)throw new Error("Enter a public media URL or choose private proxy delivery");
 if(input.forcePathStyle!==undefined&&typeof input.forcePathStyle!=="boolean")throw new Error("Path-style setting must be on or off");
 return {bucket,region,endpoint:endpoint||undefined,accessKeyId,secretAccessKey,keyPrefix,mode,publicBase:publicBase||undefined,forcePathStyle:input.forcePathStyle as boolean|undefined??previous?.forcePathStyle??false};
}
export function savedProjectStorage(project:ProjectProfile):ObjectStorageSettings|undefined{
 const encrypted=project.connection?.storageEncrypted;if(!encrypted)return undefined;
 return validateStorage(JSON.parse(decryptProjectSecret(encrypted)));
}
export function encryptStorage(settings:ObjectStorageSettings){return encryptProjectSecret(JSON.stringify(settings));}
export function publicStorage(project:ProjectProfile){
 const storage=savedProjectStorage(project);if(!storage)return undefined;
 const {accessKeyId,secretAccessKey,...safe}=storage;
 return {...safe,accessKeyConfigured:!!accessKeyId,secretKeyConfigured:!!secretAccessKey};
}
