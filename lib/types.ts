export type StageName = "outline" | "content" | "image" | "review";
export type StageStatus = "pending" | "approved" | "invalidated";
export interface KeywordCluster {id: string; primary: string; secondary: string[]; intent: "informational" | "commercial" | "comparison" | "transactional"; pillarIds: string[]; topics: string[];origin?:"site"}
export interface PillarPage {id: string; title: string; url: string; anchorText: string; keywords: string[]}
export interface EditorialSettings {wordCountMin: number; wordCountMax: number; imageCount: 1 | 2 | 3 | 4; keywords: KeywordCluster[]; pillars: PillarPage[]}
export interface GenerationCycle {enabled: boolean; postsPerWeek: 1 | 2; weekdays: number[]; generationTime: string; leadDays: number; nextRunAt?: string; lastRunAt?: string; lastJobId?: string; lastError?: string}
export interface ArticleBrief {primaryKeyword: string; secondaryKeywords: string[]; pillarIds: string[]; targetWordCountMin: number; targetWordCountMax: number; imageCount: number}
export interface SitePage {url:string; title:string; description:string; headings:string[]; text:string; kind:"service"|"article"|"page"; canonical:string; links:string[]; wordCount:number}
export interface ExistingArticle {id:string; title:string; url:string; summary:string; keyword:string; status:string; source:"site"|"destination"|"studio"}
export interface SiteAnalysis {
  summary:string; audience:string; tone:string; services:Array<{name:string; url:string; description:string}>;
  articleStructures:Array<{name:string; sections:string[]}>; gaps:string[]; warnings:string[];
  editorial:EditorialSettings;
}
export interface SiteKnowledge {siteUrl:string; scannedAt:string; pages:SitePage[]; articleUrls?:string[]; articles:ExistingArticle[]; analysis:SiteAnalysis; warnings:string[]; discoveredUrls:number; truncated:boolean}
export interface SiteIntelligence {enabled:boolean; refreshDays:number; maxPages:number; lastError?:string; lastAttemptAt?:string;scanId?:string;refreshingUntil?:string}
export interface ArticlePlan {
  topic:string; primaryKeyword:string; secondaryKeywords:string[]; pillarIds:string[]; serviceUrl:string;
  format:string; intent:string; angle:string; rationale:string; sourceUrls:string[]; outline:OutlineSection[];
  duplicateRisk:"low"|"high"; closestExistingUrl:string; distinctReason:string;
}
export interface KeywordReport {
  wordCount: number;
  primary: {keyword: string; count: number; density: number; inTitle: boolean; inIntroduction: boolean; inHeadings: boolean};
  secondary: Array<{keyword: string; count: number; density: number}>;
  internalLinks: Array<{url: string; anchor: string; pillarId?: string}>; missingPillars: string[]; warnings: string[];
}
export interface ObjectStorageSettings {bucket:string;region:string;endpoint?:string;keyPrefix:string;mode:"proxy"|"public";publicBase?:string;accessKeyId:string;secretAccessKey:string;forcePathStyle:boolean}
export interface ProjectProfile {
  id: string; name: string; siteUrl: string; brand: string; audience: string; language: string;
  approvedFacts: string[]; systemPrompt: string; articlePrompt: string; imageStyle: string;
  textModel: string; imageModel: string;
  publisher: { adapter: "mock" | "successvan-mongodb"; enabled: boolean; destination: string };
  connection?: { uriEncrypted?: string; storageEncrypted?:string; localResearchAllowed?:boolean; uriEnv?: string; databaseName?: string; collectionName?: string; storageEnvPrefix?: string; mediaStorage?: "s3" | "mongodb" };
  telegramEnabled: boolean; publicationTimezone: string; publicationTime: string;
  editorial?: EditorialSettings; generationCycle?: GenerationCycle;
  siteIntelligence?:SiteIntelligence; siteKnowledge?:SiteKnowledge;
  createdAt: string; updatedAt: string;
}
export interface OutlineSection { heading: string; goal: string }
export interface EditorialScore { total: number; label: "needs-work" | "solid" | "strong"; breakdown: Record<string, number>; reasons: string[] }
export interface GeneratedImage {
  id: string; mimeType: "image/svg+xml" | "image/png" | "image/jpeg" | "image/webp";
  role?: "cover" | "inline"; sectionId?: string; caption?: string; assetId?: string; src?: string;
  encoding: "utf8" | "base64"; filename: string; alt: string; prompt: string; data: string;
}
export interface BlogDocument {
  content: {
    topic: string; summary: string; conclusion: string; compiledHtml: string; tableOfContents: boolean;
    headings: Array<{id: string; level: number; text: string; content: string; type: "normal"; generateImage: boolean}>;
    faqs: Array<{id: string; question: string; answer: string}>;
  };
  seo: {seoTitle: string; seoDescription: string; focusKeyword: string; canonicalUrl: string; tags: string[]; author: string; publishDate: string | null; anchors: Array<{id: string; keyword: string; url: string}>};
  media: {featuredImage: string; mediaLibrary: Array<{id: string; type: "image"; url: string; s3Key: string; alt: string; caption: string; filename: string; size: number}>};
  generationProgress: {currentStep: "completed"; headingsApproved: boolean; imagesApproved: boolean; contentApproved: boolean[]; summaryApproved: boolean; conclusionApproved: boolean; faqApproved: boolean; seoApproved: boolean};
  slug: string; status: "draft" | "scheduled" | "published"; scheduledPublishDate: string | null;
  views: number; readingTime: number; wordCount: number; seoScore: number;
}
export interface GenerationJob {
  id: string; projectId: string; topic: string; imagePrompt?: string; useOpenAI?: boolean; deliveryId?: string;
  outcome: "generating" | "review_required" | "draft" | "failed"; currentStage: StageName;
  stages: Record<StageName, {status: StageStatus; revision: number}>;
  outline: OutlineSection[]; outlineProvider?: string; articleHtml: string; faqs: Array<{question: string; answer: string}>;
  seo: {title: string; description: string; slug: string}; images: GeneratedImage[]; score: EditorialScore | null;
  blog?: BlogDocument; reviewNonce?: string; editorial?: ArticleBrief; keywordReport?: KeywordReport; cycleSlot?: string;
  sitePlan?:ArticlePlan; siteSnapshotAt?:string; contentSources?:SitePage[];
  automaticTopic?:boolean; telegramQueued?:boolean; generationQueued?:boolean;
  siteContext?:{summary:string;audience:string;tone:string};
  telegram: {status: "not-requested" | "unconfigured" | "sent" | "failed"; detail?: string};
  publication: {
    requestedDate: string; requestedTime?: string;
    status: "unapproved" | "approved" | "invalidated" | "date-required" | "rejected";
    approvedAt?: string; approvedBy?: string; rejectedAt?: string; scheduledFor?: string; approvalFingerprint?: string; destinationFingerprint?: string;
    runStatus?: "idle" | "running" | "mock-published" | "scheduled" | "published" | "failed";
    externalId?: string; attemptedAt?: string; publicUrl?: string; error?: string; active: boolean;
  };
  error?: string; createdAt: string; updatedAt: string;
}
export interface StoreData {
  projects: ProjectProfile[]; jobs: GenerationJob[];
  directCallers?:Array<{id:string;secretHash:string;projectIds:string[];enabled:boolean}>;
  meta?: {telegramDraftSessions?:Record<string,{projectId:string;expiresAt:number}>; telegramOffset?: number; workerHeartbeat?: string; workerError?: string};
}
