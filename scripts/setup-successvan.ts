import { readFile, writeFile, chmod } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { parse } from "dotenv";
async function main() {
  const targetPath = resolve(process.argv[2] || "../succesvanfinal");
  const target = parse(await readFile(resolve(targetPath, ".env")));
  if (!target.MONGODB_URI) throw new Error("Success Van's MongoDB connection is missing");
  const localPath = resolve(".env");
  let content = await readFile(localPath, "utf8").catch(() => "");
  const current = parse(content);
  const updates: Record<string,string> = {
    BLOG_STORAGE: "mongodb", MONGODB_URI: current.MONGODB_URI || target.MONGODB_URI,
    BLOG_GENERATOR_DB_NAME: current.BLOG_GENERATOR_DB_NAME || "blog_generator",
    SUCCESS_VAN_MONGODB_URI: target.MONGODB_URI,
    TELEGRAM_MODE: current.TELEGRAM_MODE || "polling",
    ENABLE_TELEGRAM_DELIVERY: "true", ENABLE_PUBLICATION_RUNNER: "true",
    GENERATION_PROVIDER: current.OPENAI_API_KEY || target.OPENAI_API_KEY ? "openai" : "local",
  };
  if (!current.OPENAI_API_KEY && target.OPENAI_API_KEY) updates.OPENAI_API_KEY = target.OPENAI_API_KEY;
  for (const key of ["ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "S3_BUCKET", "S3_REGION"]) if (target[key]) updates[`SUCCESS_VAN_${key}`] = target[key];
  for (const key of ["PROJECT_CONNECTION_SECRET", "TELEGRAM_WEBHOOK_SECRET", "PREVIEW_SIGNING_SECRET", "ADMIN_API_KEY", "RUNNER_SECRET"]) {
    if (!current[key] || current[key].startsWith("replace-")) updates[key] = randomBytes(32).toString("base64url");
  }
  for (const [key,value] of Object.entries(updates)) {
    const line = `${key}=${JSON.stringify(value)}`;
    const regex = new RegExp(`^${key}=.*$`, "m");
    content = regex.test(content) ? content.replace(regex, () => line) : content.trimEnd() + "\n" + line + "\n";
  }
  await writeFile(localPath, content, {mode: 0o600});
  await chmod(localPath, 0o600);
  Object.assign(process.env, current, updates);
  const {centralDatabase} = await import("../lib/mongo");
  const db = await centralDatabase();
  await db.collection("jobs").createIndex({projectId: 1, createdAt: -1});
  await db.collection("jobs").createIndex({"publication.status": 1, "publication.scheduledFor": 1, "publication.runStatus": 1});
  const {migrateLocalArchive, updateStore} = await import("../lib/store");
  const {configureProject} = await import("../lib/projects");
  const {testConnection} = await import("../lib/connections");
  const result = await migrateLocalArchive();
  const project = await updateStore(data => {
    let project = data.projects.find(item => item.connection?.uriEnv === "SUCCESS_VAN_MONGODB_URI");
    if (!project) {
      let siteUrl = target.NEXT_PUBLIC_API_BASE_URL || target.APP_URL || "https://successvanhire.co.uk";
      if (!/^https?:\/\//.test(siteUrl) || /localhost|127\.0\.0\.1/.test(siteUrl)) siteUrl = "https://successvanhire.co.uk";
      project = configureProject({name: "Success Van", brand: "Success Van Hire", siteUrl, audience: "UK drivers and businesses comparing practical van hire options", language: "English", publicationTimezone: "Europe/London", publicationTime: "09:00", telegramEnabled: true, uriEnv: "SUCCESS_VAN_MONGODB_URI", collectionName: "blogs", storageEnvPrefix: "SUCCESS_VAN", publisher: {adapter: "successvan-mongodb", enabled: true, destination: "Success Van · blogs"}, systemPrompt: "You are an editorial writer for Success Van Hire. Write accurate, useful UK English. Do not invent prices, vehicle availability, policies, testimonials or statistics. Use the approved project facts only; state uncertainties clearly.", articlePrompt: "Create a publishable, helpful blog article with a clear introduction, descriptive H2 sections, concrete reader advice, a conclusion, FAQs and concise SEO metadata. Avoid generic filler and keyword stuffing."});
      data.projects.push(project);
    }
    return project;
  });
  const connection = await testConnection(project);
  console.log(JSON.stringify({configured: true, importedRecords: result.imported, project: project.name, databaseConnected: connection.ok, destinationCollection: connection.collectionName, centralDatabase: process.env.BLOG_GENERATOR_DB_NAME}));
  process.exit(0);
}
void main().catch(() => {console.error("Setup could not complete. Check the source environment file, database access and network allowlist. No credentials were printed."); process.exit(1);});
