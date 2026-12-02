import {usesMongo,centralDatabase} from "./mongo";
import {readStore,updateStore} from "./store";
import { createHash,timingSafeEqual } from "node:crypto";

export interface DirectCaller {
  id: string;
  projectIds: string[];
}

function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function bearerToken(value: string | null) {
  return value?.startsWith("Bearer ") ? value.slice(7) : "";
}

export function authorizeDirectCaller(callerId: string, token: string, rawRegistry?: string): DirectCaller | null {
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(callerId) || !token || !rawRegistry || rawRegistry.length > 32_000) return null;
  try {
    const registry = JSON.parse(rawRegistry) as Record<string, { secret?: unknown; projectIds?: unknown }>;
    const entry = registry[callerId];
    if (!entry || typeof entry.secret !== "string" || !equal(token, entry.secret) || !Array.isArray(entry.projectIds)) return null;
    const projectIds = entry.projectIds.filter((value): value is string => typeof value === "string" && value.length > 0);
    return projectIds.length ? { id: callerId, projectIds: [...new Set(projectIds)] } : null;
  } catch {
    return null;
  }
}

export function hashCallerSecret(secret:string){return createHash("sha256").update(secret).digest("hex");}
export async function saveDirectCaller(id:string,secretHash:string,projectIds:string[]){
 const record={id,secretHash,projectIds:[...new Set(projectIds)],enabled:true};
 if(usesMongo()){const db=await centralDatabase();await db.collection("direct_callers").updateOne({id},{$set:record},{upsert:true});}
 else await updateStore(data=>{data.directCallers=[...(data.directCallers||[]).filter(item=>item.id!==id),record];},{hydrateImages:false});
}
export async function authorizeStoredDirectCaller(id:string,token:string):Promise<DirectCaller|null>{
 if(!/^[a-z0-9][a-z0-9-]{1,63}$/.test(id)||!token||token.length>4000)return null;
 const record=usesMongo()?await (await centralDatabase()).collection("direct_callers").findOne({id,enabled:true}):(await readStore({hydrateImages:false})).directCallers?.find(item=>item.id===id&&item.enabled);
 if(!record||typeof record.secretHash!=="string"||!equal(hashCallerSecret(token),record.secretHash)||!Array.isArray(record.projectIds))return null;
 return {id,projectIds:record.projectIds.filter((value:unknown):value is string=>typeof value==="string")};
}
