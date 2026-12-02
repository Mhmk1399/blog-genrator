import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { centralDatabase, usesMongo } from "./mongo";
import type { GenerationJob, StoreData } from "./types";
const STORE_DIR = process.env.BLOG_DATA_DIR || path.join(process.cwd(), ".data");
const STORE_PATH = path.join(STORE_DIR, "blog-generator.json");
const EMPTY: StoreData = {projects: [], jobs: []};
let queue = Promise.resolve();
async function readFileStore(): Promise<StoreData> {
  try { return JSON.parse(await readFile(STORE_PATH, "utf8")) as StoreData; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return structuredClone(EMPTY); throw error; }
}
export async function readStore(options:{hydrateImages?:boolean}={}): Promise<StoreData> {
  if (!usesMongo()) return readFileStore();
  const db = await centralDatabase();
  const [projects, jobs, state] = await Promise.all([
    db.collection("projects").find({}, {projection: {_id: 0}}).toArray(),
    db.collection("jobs").find({}, {projection: {_id: 0}}).toArray(),
    db.collection<{_id: string; meta?: StoreData["meta"]}>("system").findOne({_id: "state"}),
  ]);
  const result = {projects, jobs, meta: state?.meta} as unknown as StoreData;
  const ids = result.jobs.flatMap(job => job.images.filter(image => image.assetId && !image.data).map(image => image.assetId!));
  if (ids.length && options.hydrateImages!==false) {
    const assets = await db.collection<{_id: string; data: string}>("assets").find({_id: {$in: ids}}).toArray();
    const map = new Map(assets.map(asset => [asset._id, asset.data]));
    for (const job of result.jobs) for (const image of job.images) if (image.assetId && !image.data) {
      const payload = map.get(image.assetId);
      if (payload === undefined) throw new Error("An article image is missing from the archive");
      image.data = payload;
    }
  }
  return result;
}
export async function hydrateJobImages(job: GenerationJob) {
  const ids = job.images.filter(image => image.assetId && !image.data).map(image => image.assetId!);
  if (!ids.length || !usesMongo()) return job;
  const db = await centralDatabase();
  const assets = await db.collection<{_id: string; data: string}>("assets").find({_id: {$in: ids}}).toArray();
  const data = new Map(assets.map(asset => [asset._id, asset.data]));
  for (const image of job.images) if (image.assetId && !image.data) {
    const payload = data.get(image.assetId);
    if (!payload) throw new Error("An article image is missing from the archive");
    image.data = payload;
  }
  return job;
}

export function updateStore<T>(mutate: (data: StoreData) => T | Promise<T>, options:{hydrateImages?:boolean}={}): Promise<T> {
  const operation = queue.then(async () => {
    if (!usesMongo()) {
      const data = await readFileStore();
      const result = await mutate(data);
      await mkdir(STORE_DIR, {recursive: true});
      const temporary = `${STORE_PATH}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(data, null, 2), {mode: 0o600});
      await rename(temporary, STORE_PATH);
      return result;
    }
    const db = await centralDatabase();
    const locks = db.collection<{_id: string; owner: string; expires: Date}>("locks");
    const owner = randomUUID();
    const deadline = Date.now() + 30_000;
    while (true) {
      try {
        const lock = await locks.findOneAndUpdate({_id: "store", expires: {$lt: new Date()}}, {$set: {owner, expires: new Date(Date.now() + 120_000)}}, {upsert: true, returnDocument: "after"});
        if (lock?.owner === owner) break;
      } catch (error) { if ((error as {code?: number}).code !== 11000) throw error; }
      if (Date.now() > deadline) throw new Error("Archive is busy. Please retry shortly.");
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    let leaseLost = false;
    const heartbeat = setInterval(() => { void locks.updateOne({_id: "store", owner}, {$set: {expires: new Date(Date.now() + 120_000)}}).then(result => {if (!result.matchedCount) leaseLost = true;}).catch(() => {leaseLost = true;}); }, 20_000);
    try {
      const data = await readStore(options);
      const beforeMeta = structuredClone(data.meta || {});
      const originalIds = {projects: data.projects.map(item => item.id), jobs: data.jobs.map(item => item.id)};
      const before = new Map([...data.projects, ...data.jobs].map(item => [item.id, JSON.stringify(item)]));
      const result = await mutate(data);
      if (leaseLost) throw new Error("Archive write lease expired. Retry the operation.");
      // A separate document per job avoids MongoDB's document limit for a growing archive.
      for (const [collection, items] of [["projects", data.projects], ["jobs", data.jobs]] as const) {
        const remaining = new Set(items.map(item => item.id));
        const removed = originalIds[collection].filter(id => !remaining.has(id));
        const changed = items.filter(item => before.get(item.id) !== JSON.stringify(item));
        if (changed.length) {
          const replacements: Array<{_id: string} & Record<string, unknown>> = [];
          const assetIds = collection === "jobs" ? changed.flatMap(item => (item as import("./types").GenerationJob).images.map(image => image.id)) : [];
          const existingAssets = assetIds.length ? new Set((await db.collection<{_id:string}>("assets").find({_id:{$in:assetIds}},{projection:{_id:1}}).toArray()).map(asset=>asset._id)) : new Set<string>();
          for (const item of changed) {
            let document: {_id: string} & Record<string, unknown> = {...item, _id: item.id};
            if (collection === "jobs") {
              const job = item as import("./types").GenerationJob;
              const images = [];
              for (const image of job.images) {
                if (Buffer.byteLength(image.data,"utf8") > 14_000_000) throw new Error("An individual image exceeds archive storage bounds");
                if(!existingAssets.has(image.id)) {await db.collection<{_id: string; data: string}>("assets").updateOne({_id:image.id},{$setOnInsert:{data:image.data}},{upsert:true});existingAssets.add(image.id);}
                images.push({...image,data:"",assetId:image.id});
              }
              document = {...document,images};
            }
            replacements.push(document);
          }
          await db.collection<{_id: string} & Record<string, unknown>>(collection).bulkWrite(replacements.map(document => ({replaceOne:{filter:{_id:document._id},replacement:document,upsert:true}})));
        }
        if (removed.length) {
          await db.collection<{_id: string}>(collection).deleteMany({_id: {$in: removed}});
          if (collection === "jobs") {
            const remainingImageIds = data.jobs.flatMap(job => job.images.map(image => image.id));
            await db.collection<{_id: string}>("assets").deleteMany({_id: {$nin: remainingImageIds}});
          }
        }
      }
      const metaPatch = Object.fromEntries(Object.entries(data.meta || {}).filter(([key,value]) => value !== beforeMeta[key as keyof typeof beforeMeta]));
      if (Object.keys(metaPatch).length) await updateMetadata(metaPatch);
      return result;
    } finally { clearInterval(heartbeat); await locks.deleteOne({_id: "store", owner}); }
  });
  queue = operation.then(() => undefined, () => undefined);
  return operation;
}
export async function migrateLocalArchive() {
  if (!usesMongo()) return {imported: 0};
  const local = await readFileStore();
  return updateStore(data => {
    let imported = 0;
    for (const project of local.projects) if (!data.projects.some(item => item.id === project.id)) {data.projects.push(project); imported++;}
    for (const job of local.jobs) if (!data.jobs.some(item => item.id === job.id)) {data.jobs.push(job); imported++;}
    return {imported};
  });
}


// Workers read tiny metadata/due-job projections rather than downloading every image on each tick.
export async function readMetadata(): Promise<NonNullable<StoreData["meta"]>> {
  if (!usesMongo()) return (await readFileStore()).meta || {};
  const db = await centralDatabase();
  return (await db.collection<{_id: string; meta?: StoreData["meta"]}>("system").findOne({_id: "state"}))?.meta || {};
}
export async function updateMetadata(patch: NonNullable<StoreData["meta"]>) {
  if (!usesMongo()) {await updateStore(data => {const telegramOffset = patch.telegramOffset === undefined ? data.meta?.telegramOffset : Math.max(data.meta?.telegramOffset || 0, patch.telegramOffset); data.meta = {...data.meta, ...patch, ...(telegramOffset === undefined ? {} : {telegramOffset})};}); return;}
  const db = await centralDatabase();
  const fields: Record<string, unknown> = {};
  for (const [key,value] of Object.entries(patch)) if (key !== "telegramOffset" && value !== undefined) fields[`meta.${key}`] = value;
  await db.collection<{_id: string; meta?: StoreData["meta"]}>("system").updateOne({_id: "state"}, {
    ...(Object.keys(fields).length ? {$set: fields} : {}),
    ...(patch.telegramOffset !== undefined ? {$max: {"meta.telegramOffset": patch.telegramOffset}} : {}),
  }, {upsert: true});
}
export async function dueJobIds() {
  const now = new Date().toISOString();
  if (!usesMongo()) return (await readFileStore()).jobs.filter(job => job.publication.status === "approved" && ["scheduled", "failed", "idle"].includes(job.publication.runStatus || "idle") && !!job.publication.scheduledFor && job.publication.scheduledFor <= now).map(job => job.id);
  const db = await centralDatabase();
  const jobs = await db.collection("jobs").find({
    "publication.status": "approved", "publication.scheduledFor": {$type: "string", $lte: now},
    $or: [{"publication.runStatus": {$in: ["scheduled", "failed", "idle"]}}, {"publication.runStatus": {$exists: false}}],
  }, {projection: {_id: 0, id: 1}}).toArray();
  return jobs.map(job => String(job.id));
}
