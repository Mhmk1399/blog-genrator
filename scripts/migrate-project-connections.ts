import {loadEnvConfig} from "@next/env";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {parse} from "dotenv";
loadEnvConfig(process.cwd());
async function main(){
 const source=await readFile(".env","utf8"),env={...process.env,...parse(source)};
 const {updateStore}=await import("../lib/store"),{migrateProjectConfiguration}=await import("../lib/project-config-migration");
 const {saveDirectCaller}=await import("../lib/caller-auth");
 const result=await updateStore(data=>migrateProjectConfiguration(data,env),{hydrateImages:false});
 for(const caller of result.callers)await saveDirectCaller(caller.id,caller.secretHash,caller.projectIds);
 const cleaned=source.split(/\r?\n/).filter(line=>{const match=line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)=/);return !match||!result.removeKeys.includes(match[1]);}).join("\n");
 await mkdir(".data/migrations",{recursive:true});
 await writeFile(".data/migrations/project-connections.json",JSON.stringify({completedAt:new Date().toISOString(),databaseConnections:result.databases,bucketConnections:result.buckets,callerCount:result.callers.length,removedKeys:result.removeKeys}),{mode:0o600});
 const temporary=".env.connection-migration.tmp";await writeFile(temporary,cleaned,{mode:0o600});
 const {rename}=await import("node:fs/promises");await rename(temporary,".env");
 console.log(JSON.stringify({migrated:true,databaseConnections:result.databases,bucketConnections:result.buckets,directCallers:result.callers.length,removedProjectEnvKeys:result.removeKeys.filter(key=>env[key]!==undefined).length}));
 process.exit(0);
}
void main().catch(error=>{console.error(error instanceof Error?error.message:"Project migration failed; environment file preserved");process.exit(1);});
