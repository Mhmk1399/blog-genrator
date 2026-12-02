import { createHash } from "node:crypto";
import { ObjectId, type Db } from "mongodb";
import {uploadObjectMedia} from "./object-storage";
import {savedProjectStorage} from "./storage-settings";
import { destinationDatabase, projectUri } from "./connections";
import { buildBlogDocument } from "./blog-document";
import { publicationFingerprint } from "./publisher";
import type { GenerationJob, ProjectProfile, BlogDocument } from "./types";
export function destinationFingerprint(project: ProjectProfile) {
  const storage=project.connection?.mediaStorage==="s3"?savedProjectStorage(project):undefined;
  return createHash("sha256").update(JSON.stringify({uri: projectUri(project).replace(/(mongodb(?:\+srv)?:\/\/)[^/@]*@/, "$1"), databaseName: project.connection?.databaseName, collectionName: project.connection?.collectionName || "blogs", adapter: project.publisher.adapter,storageDestination:storage?[storage.endpoint,storage.bucket,storage.region,storage.keyPrefix,storage.mode,storage.publicBase]:undefined})).digest("hex");
}
export async function uploadMedia(project: ProjectProfile, job: GenerationJob, database?: Db): Promise<BlogDocument["media"]> {
  const images = job.images.filter(image => image.mimeType !== "image/svg+xml");
  if (!images.length) return {featuredImage: "", mediaLibrary: []};
  if (project.connection?.mediaStorage === "mongodb") {
    const db = database || await destinationDatabase(project);
    const mediaLibrary: BlogDocument["media"]["mediaLibrary"] = [];
    for (const image of images) {
      const id = new ObjectId(createHash("sha256").update(`${project.id}:${job.id}:${image.id}`).digest("hex").slice(0,24));
      const bytes = Buffer.from(image.data, "base64");
      if (!bytes.length || bytes.length > 10_000_000) throw new Error("Image exceeds the MongoDB media size limit");
      await db.collection("blog_media").updateOne({_id: id}, {$setOnInsert: {generatorJobId: job.id, mimeType: image.mimeType, bytes, alt: image.alt, createdAt: new Date()}}, {upsert: true});
      mediaLibrary.push({id: image.id, type: "image", url: new URL(`/api/blog/media/${id.toHexString()}`, project.siteUrl).toString(), s3Key: "", alt: image.alt, caption: image.caption || "", filename: image.filename, size: bytes.length});
    }
    return {featuredImage: mediaLibrary[0]?.url || "", mediaLibrary};
  }
  return uploadObjectMedia(project,job,database);
}
export function assertApprovedForDelivery(project: ProjectProfile, job: GenerationJob) {
  if (process.env.ENABLE_PUBLICATION_RUNNER !== "true") throw new Error("Publishing is globally disabled. Enable publication delivery before approving articles.");
  if (!project.publisher.enabled || project.publisher.adapter !== "successvan-mongodb") throw new Error("Enable the MongoDB publishing destination for this project first");
  if (job.publication.status !== "approved" || job.stages.review.status !== "approved" || job.outcome !== "draft") throw new Error("Approve the complete article before delivery");
  if (job.publication.approvalFingerprint !== publicationFingerprint(job)) throw new Error("Article changed after approval. Review it again.");
  if (!job.publication.scheduledFor) throw new Error("Choose a publication date and time first");
  if (job.publication.destinationFingerprint !== destinationFingerprint(project)) throw new Error("Project destination changed after approval. Restore its connection before retrying.");
}
export async function deliverToDestination(project: ProjectProfile, job: GenerationJob, now = new Date(), dependencies: {databaseFor?: (project: ProjectProfile) => Promise<Db>; uploadImages?: typeof uploadMedia} = {}) {
  assertApprovedForDelivery(project, job);
  const db = await (dependencies.databaseFor || destinationDatabase)(project);
  const collection = db.collection(project.connection?.collectionName || "blogs");
  const id = new ObjectId(createHash("sha256").update(`${project.id}:${job.id}`).digest("hex").slice(0,24));
  const scheduledFor = new Date(job.publication.scheduledFor!);
  if (!Number.isFinite(scheduledFor.getTime())) throw new Error("Invalid approved publication time");
  const status = scheduledFor <= now ? "published" : "scheduled";
  const existing = await collection.findOne({_id: id});
  if (existing && existing.generatorJobId !== job.id) throw new Error("Destination record collision; no content was changed");
  if (existing?.generatorFingerprint && existing.generatorFingerprint !== job.publication.approvalFingerprint) throw new Error("Destination already contains a different revision of this article");
  let slug = existing?.slug as string | undefined;
  if (!existing) {
    let blog = buildBlogDocument(project, job);
    const slugCollision = await collection.findOne({slug: blog.slug});
    if (slugCollision) blog.slug = `${blog.slug.slice(0,65)}-${job.id.slice(0,8)}`;
    blog.seo.canonicalUrl = new URL(`/blog/${blog.slug}`, project.siteUrl).toString();
    const media = await (dependencies.uploadImages || uploadMedia)(project, job, db);
    const preservedSlug = blog.slug;
    blog = buildBlogDocument(project,job,Object.fromEntries(media.mediaLibrary.map(image => [image.id,image.url])));
    blog.slug = preservedSlug;
    blog.seo.canonicalUrl = new URL("/blog/"+blog.slug,project.siteUrl).toString();
    blog.media = media;
    const document = {
      ...blog, _id: id, status,
      seo: {...blog.seo, publishDate: status === "published" ? scheduledFor : null},
      scheduledPublishDate: status === "scheduled" ? scheduledFor : null,
      generatorJobId: job.id, generatorProjectId: project.id, generatorFingerprint: job.publication.approvalFingerprint,
      createdAt: new Date(job.createdAt), updatedAt: now,
    };
    // $setOnInsert and deterministic ID make retries safe even after a central save failure.
    await collection.updateOne({_id: id}, {$setOnInsert: document}, {upsert: true});
    slug = blog.slug;
    job.blog = {...blog, status, scheduledPublishDate: status === "scheduled" ? scheduledFor.toISOString() : null, seo: {...blog.seo, publishDate: status === "published" ? scheduledFor.toISOString() : null}};
  } else if (status === "published" && existing.status === "scheduled") {
    await collection.updateOne({_id: id, status: "scheduled", generatorFingerprint: job.publication.approvalFingerprint}, {$set: {status: "published", "seo.publishDate": scheduledFor, scheduledPublishDate: null, updatedAt: now}});
  } else if (existing.status !== "scheduled" && existing.status !== "published") {
    throw new Error("Destination article was archived or edited outside this dashboard. Resolve it in the destination first.");
  }
  job.publication.externalId = id.toHexString();
  job.publication.runStatus = existing?.status === "published" ? "published" : status;
  job.publication.publicUrl = new URL(`/blog/${slug}`, project.siteUrl).toString();
  job.publication.active = false;
  job.publication.attemptedAt = now.toISOString();
  delete job.publication.error;
  job.updatedAt = now.toISOString();
  return {job, simulation: false, idempotent: !!existing};
}
