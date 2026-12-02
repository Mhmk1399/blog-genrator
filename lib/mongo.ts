import { MongoClient } from "mongodb";
const clients = new Map<string, Promise<MongoClient>>();
export function mongoClient(uri: string) {
  let connection = clients.get(uri);
  if (!connection) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000, maxPoolSize: 10, ignoreUndefined: true });
    connection = client.connect().catch(() => {
      clients.delete(uri);
      void client.close();
      throw new Error("Database connection failed. Check the connection address, credentials and network allowlist.");
    });
    clients.set(uri, connection);
  }
  return connection;
}
export function centralDatabaseName() { return process.env.BLOG_GENERATOR_DB_NAME || "blog_generator"; }
export function usesMongo() { return process.env.BLOG_STORAGE !== "file" && !!process.env.MONGODB_URI; }
export async function centralDatabase() {
  if (!process.env.MONGODB_URI) throw new Error("Central database is not configured");
  return (await mongoClient(process.env.MONGODB_URI)).db(centralDatabaseName());
}
