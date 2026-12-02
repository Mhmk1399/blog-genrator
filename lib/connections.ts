import type {ProjectProfile} from "./types";
import {mongoClient,centralDatabaseName,usesMongo} from "./mongo";
import {decryptProjectSecret} from "./project-secrets";
import {publicStorage} from "./storage-settings";
export {encryptProjectSecret as encryptConnection} from "./project-secrets";
export function projectUri(project:ProjectProfile){
 const encrypted=project.connection?.uriEncrypted;
 if(!encrypted)throw new Error("Enter this project's MongoDB connection in the dashboard");
 const uri=decryptProjectSecret(encrypted);
 if(!/^mongodb(?:\+srv)?:\/\//.test(uri))throw new Error("The saved database connection is invalid");
 return uri;
}
export function publicProject(project:ProjectProfile){
 const connection={...project.connection},connectionConfigured=!!connection.uriEncrypted,storageConfigured=!!connection.storageEncrypted;
 delete connection.uriEncrypted;delete connection.storageEncrypted;delete connection.uriEnv;delete connection.storageEnvPrefix;
 const knowledge=project.siteKnowledge;
 return {...project,siteKnowledge:knowledge?{...knowledge,pages:knowledge.pages.map(page=>({...page,text:undefined,links:undefined}))}:undefined,connection,connectionConfigured,storageConfigured,storage:publicStorage(project)};
}
export async function destinationDatabase(project:ProjectProfile){
 const client=await mongoClient(projectUri(project)),db=client.db(project.connection?.databaseName||undefined);
 if(usesMongo()&&db.databaseName===centralDatabaseName())throw new Error("Destination database must be separate from the central archive");
 return db;
}
export async function testConnection(project:ProjectProfile){
 const db=await destinationDatabase(project);await db.command({ping:1});
 return {ok:true,databaseName:db.databaseName,collectionName:project.connection?.collectionName||"blogs"};
}
