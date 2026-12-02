import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { ProjectProfile } from "./types";
import { mongoClient, centralDatabaseName, usesMongo } from "./mongo";
function key() {
  const secret = process.env.PROJECT_CONNECTION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Set PROJECT_CONNECTION_SECRET to a random secret of at least 32 characters");
  return createHash("sha256").update(secret).digest();
}
export function encryptConnection(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString("base64url")).join(".");
}
function decryptConnection(value: string) {
  try {
    const [iv, tag, body] = value.split(".").map(part => Buffer.from(part, "base64url"));
    const cipher = createDecipheriv("aes-256-gcm", key(), iv);
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(body), cipher.final()]).toString("utf8");
  } catch { throw new Error("Unable to decrypt this connection. Check PROJECT_CONNECTION_SECRET."); }
}
export function projectUri(project: ProjectProfile) {
  const connection = project.connection;
  const uri = connection?.uriEncrypted ? decryptConnection(connection.uriEncrypted) : connection?.uriEnv ? process.env[connection.uriEnv] : undefined;
  if (!uri || !/^mongodb(?:\+srv)?:\/\//.test(uri)) throw new Error("Configure a MongoDB connection for this project first");
  return uri;
}
export function publicProject(project: ProjectProfile) {
  const { uriEncrypted, ...connection } = project.connection || {};
  const knowledge=project.siteKnowledge;
  return { ...project,siteKnowledge:knowledge?{...knowledge,pages:knowledge.pages.map(page=>({...page,text:undefined,links:undefined}))}:undefined, connection, connectionConfigured: !!(uriEncrypted || (connection.uriEnv && process.env[connection.uriEnv])) };
}
export async function destinationDatabase(project: ProjectProfile) {
  const client = await mongoClient(projectUri(project));
  const db = client.db(project.connection?.databaseName || undefined);
  // Never allow a destination to overwrite the central project/job collections.
  if (usesMongo() && db.databaseName === centralDatabaseName()) throw new Error("Destination database must be separate from the central archive");
  return db;
}
export async function testConnection(project: ProjectProfile) {
  const db = await destinationDatabase(project);
  await db.command({ ping: 1 });
  return { ok: true, databaseName: db.databaseName, collectionName: project.connection?.collectionName || "blogs" };
}
