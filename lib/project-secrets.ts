import {createCipheriv,createDecipheriv,createHash,randomBytes} from "node:crypto";
function key(){
 const secret=process.env.PROJECT_CONNECTION_SECRET;
 if(!secret||secret.length<32)throw new Error("Configure the service's project encryption key before saving connections");
 return createHash("sha256").update(secret).digest();
}
export function encryptProjectSecret(value:string){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key(),iv);
 const encrypted=Buffer.concat([cipher.update(value,"utf8"),cipher.final()]);
 return [iv,cipher.getAuthTag(),encrypted].map(part=>part.toString("base64url")).join(".");
}
export function decryptProjectSecret(value:string){
 try{
  const parts=value.split(".");if(parts.length!==3)throw new Error("Invalid encrypted value");
  const [iv,tag,body]=parts.map(part=>Buffer.from(part,"base64url")),cipher=createDecipheriv("aes-256-gcm",key(),iv);
  cipher.setAuthTag(tag);return Buffer.concat([cipher.update(body),cipher.final()]).toString("utf8");
 }catch{throw new Error("Unable to read the saved project connection. Check the service encryption key.");}
}
