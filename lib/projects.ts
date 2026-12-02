import { configureEditorial } from "./editorial";
import { configureCycle } from "./cycle-time";
import { randomUUID } from "node:crypto";
import { encryptConnection } from "./connections";
import {savedProjectStorage,validateStorage,encryptStorage} from "./storage-settings";
import { assertSupportedModels } from "./models";
import type { ProjectProfile } from "./types";
function text(value: unknown, fallback: string, limit: number) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || value.length > limit) throw new Error(`Text must contain at most ${limit} characters`);
  return value.trim();
}
export function configureProject(body: Record<string, unknown>, existing?: ProjectProfile): ProjectProfile {
  const now = new Date().toISOString();
  const usingOpenAI = process.env.GENERATION_PROVIDER === "openai";
  const project: ProjectProfile = existing ? structuredClone(existing) : {
    id: randomUUID(), name: "", brand: "", siteUrl: "", audience: "general readers", language: "English",
    approvedFacts: [], systemPrompt: "Use only verified project facts. Never invent statistics, prices or testimonials.", articlePrompt: "Write a useful, specific editorial article.", imageStyle: "Editorial photography, natural light, no lettering",
    textModel: usingOpenAI ? process.env.OPENAI_TEXT_MODEL || "local-editorial-v1" : "local-editorial-v1",
    imageModel: usingOpenAI ? process.env.OPENAI_IMAGE_MODEL || "local-svg-v1" : "local-svg-v1",
    publisher: {adapter: "successvan-mongodb", enabled: false, destination: ""}, telegramEnabled: false,
    publicationTimezone: "UTC", publicationTime: "09:00", createdAt: now, updatedAt: now,
    siteIntelligence:{enabled:true,refreshDays:7,maxPages:40},
  };
  for (const field of ["name", "brand", "audience", "language", "siteUrl", "textModel", "imageModel", "publicationTimezone", "publicationTime", "systemPrompt", "articlePrompt", "imageStyle"] as const) {
    project[field] = text(body[field], project[field], ["systemPrompt", "articlePrompt"].includes(field) ? 8000 : field === "imageStyle" ? 3500 : 500);
  }
  if (!project.name || !project.brand) throw new Error("Project name and brand are required");
  const url = new URL(project.siteUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Use an http or https site URL without credentials");
  project.siteUrl = url.toString();
  if(existing&&existing.siteUrl!==project.siteUrl){delete project.siteKnowledge;project.siteIntelligence={enabled:project.siteIntelligence?.enabled??true,refreshDays:7,maxPages:40};}
  if(body.siteIntelligence!==undefined){
    if(!body.siteIntelligence||typeof body.siteIntelligence!=="object"||Array.isArray(body.siteIntelligence))throw new Error("Provide site intelligence settings");
    const input=body.siteIntelligence as Record<string,unknown>,prior=project.siteIntelligence||{enabled:true,refreshDays:7,maxPages:40};
    const enabled=input.enabled??prior.enabled,refreshDays=input.refreshDays??prior.refreshDays,maxPages=input.maxPages??prior.maxPages;
    if(typeof enabled!=="boolean"||!Number.isInteger(refreshDays)||Number(refreshDays)<1||Number(refreshDays)>30||!Number.isInteger(maxPages)||Number(maxPages)<10||Number(maxPages)>80)throw new Error("Site research needs a 1–30 day refresh and a 10–80 page limit");
    project.siteIntelligence={...prior,enabled,refreshDays:Number(refreshDays),maxPages:Number(maxPages)};
  }
  new Intl.DateTimeFormat("en", {timeZone: project.publicationTimezone});
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(project.publicationTime)) throw new Error("Publication time must be HH:mm");
  assertSupportedModels(project.textModel, project.imageModel);
  if (body.approvedFacts !== undefined) {
    if (!Array.isArray(body.approvedFacts) || body.approvedFacts.length > 100 || body.approvedFacts.some(value => typeof value !== "string" || value.length > 2000)) throw new Error("Provide up to 100 approved facts");
    project.approvedFacts = body.approvedFacts.map(String).map(value => value.trim()).filter(Boolean);
  }
  if (typeof body.telegramEnabled === "boolean") project.telegramEnabled = body.telegramEnabled;
  const publisher = body.publisher as Partial<ProjectProfile["publisher"]> | undefined;
  if (publisher) {
    if (publisher.adapter !== undefined && !["mock", "successvan-mongodb"].includes(publisher.adapter)) throw new Error("Unsupported publishing adapter");
    project.publisher = {
      adapter: publisher.adapter || project.publisher.adapter,
      enabled: typeof publisher.enabled === "boolean" ? publisher.enabled : project.publisher.enabled,
      destination: text(publisher.destination, project.publisher.destination, 200),
    };
    if (/mongodb|:\/\//i.test(project.publisher.destination)) throw new Error("Destination is a label, not a connection address");
  }
  const connection = {...project.connection};
  if(body.uriEnv||body.storageEnvPrefix)throw new Error("Enter database and bucket settings directly in the dashboard");
  for (const field of ["databaseName", "collectionName"] as const) {
    if (body[field] !== undefined) connection[field] = text(body[field], connection[field] || "", 100);
  }
  if (body.mediaStorage !== undefined) {
    if (!["s3", "mongodb"].includes(String(body.mediaStorage))) throw new Error("Choose S3 or MongoDB image storage");
    connection.mediaStorage = body.mediaStorage as "s3" | "mongodb";
  }
  if (connection.databaseName && !/^[\p{L}\p{N}_-]{1,63}$/u.test(connection.databaseName)) throw new Error("Use a database name with letters, numbers, underscores or hyphens");
  if (connection.collectionName && !/^[a-zA-Z][a-zA-Z0-9_-]{0,80}$/.test(connection.collectionName)) throw new Error("Invalid blog collection name");
  if (body.databaseUri) {
    const uri = text(body.databaseUri, "", 4000);
    if (!/^mongodb(?:\+srv)?:\/\//.test(uri)) throw new Error("Use a MongoDB connection address");
    connection.uriEncrypted = encryptConnection(uri);
    delete connection.uriEnv;
  }
  if(body.storage!==undefined){const settings=validateStorage(body.storage,savedProjectStorage(project));connection.storageEncrypted=encryptStorage(settings);}
  if(body.localResearchAllowed!==undefined){if(typeof body.localResearchAllowed!=="boolean")throw new Error("Local research must be on or off");connection.localResearchAllowed=body.localResearchAllowed;}
  delete connection.uriEnv;delete connection.storageEnvPrefix;
  project.connection = connection;
  if (body.editorial !== undefined) {
    const previous=project.editorial;
    project.editorial = configureEditorial(body.editorial,project);
    // An edited discovery becomes user-owned and survives future AI refreshes.
    for(const cluster of project.editorial.keywords)if(cluster.origin==="site"){
      const old=previous?.keywords.find(item=>item.id===cluster.id);
      const content=(item:typeof cluster|undefined)=>item?JSON.stringify([item.primary,item.secondary,item.intent,item.pillarIds,item.topics]):"";
      if(content(cluster)!==content(old))delete cluster.origin;
    }
  }
  if (body.generationCycle !== undefined) project.generationCycle = configureCycle(body.generationCycle,project);
  else if (project.generationCycle?.enabled && (body.publicationTimezone !== undefined || body.telegramEnabled === false)) project.generationCycle = configureCycle({enabled:body.telegramEnabled === false?false:true},project);
  if(project.generationCycle?.enabled && (!process.env.OPENAI_API_KEY || process.env.ENABLE_TELEGRAM_DELIVERY !== "true" || !process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID || !process.env.PREVIEW_SIGNING_SECRET)) throw new Error("Configure OpenAI and Telegram delivery before enabling automatic drafts");
  project.updatedAt = now;
  return project;
}
