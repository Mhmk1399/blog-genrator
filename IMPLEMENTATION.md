# Draft Studio

A multi-project AI editorial dashboard with a central MongoDB archive, private previews, Telegram review and approval-gated delivery to each project's MongoDB database. The live destination adapter matches Success Van's `model/blogs.ts` document structure. No article is delivered simply by generating or previewing it.

## Run locally

Use Node.js 22.13 or newer. Install with `npm ci`.

For this workspace, the existing Success Van environment can be imported without printing credentials:

```sh
npm run setup:successvan -- /path/to/succesvanfinal
npm run editor
```

Setup stores the central archive in a separate `blog_generator` database on the configured MongoDB cluster, migrates existing local project/job records without overwriting existing IDs, and registers Success Van with an environment-referenced connection. It pings the destination; it never inserts or publishes a destination article. The source project's files are not changed. Setup is repeatable. Import credentials only from a project you own.

`npm run editor` starts the local Next.js server at port 3250, starts the schedule/Telegram worker, and opens an eight-hour private session. Alternatively use `npm run dev`, enter `ADMIN_API_KEY` in the dashboard, and run `npm run worker` in another terminal. Keep the worker running for due-time publication and Telegram button handling. The dashboard displays its last heartbeat.

## Workflow

1. Add a project, its brand facts/prompts, timezone, publication time and MongoDB destination. Test its connection. Enable destination publishing explicitly. S3 credentials are referenced through an environment prefix, such as `SUCCESS_VAN`.
2. Generate an article using the local simulator or explicitly enabled OpenAI provider. Article and image generation happen outside the archive write lock. The initial generating record is durable, and provider failures remain in the library.
3. Preview and edit the article, metadata and FAQs. Edits invalidate approval and old Telegram buttons. The structured-data tab shows the Success Van-compatible document.
4. Review the Telegram report or dashboard article. Approve with a future date/time to schedule, or explicitly choose **Publish now** in the dashboard. Reject retains the draft without delivery.
5. Approval writes a deterministic, idempotent destination document as `scheduled` or `published`. The worker changes due, approved schedules to `published`. The destination's existing 60-second public cache may delay visibility briefly. There is no dependency on Success Van's cron configuration.

Once an article has an approved delivery or destination record, editing/regeneration is locked to avoid modifying already scheduled content. Create a new draft for revisions. A failed transfer preserves approval and the failure reason for retry; the worker retries due approved transfers. Changes to the destination database/collection invalidate routing checks, preventing an old approval from delivering to a different project.

## Storage and credentials

- `MONGODB_URI` and `BLOG_GENERATOR_DB_NAME`: central archive, with separate `projects`, `jobs`, `system`, and `locks` collections. One document per article avoids an ever-growing single MongoDB document. The shared write lease prevents competing application/worker processes from overwriting one another. Keep a single configured central namespace for a deployment. MongoDB is never silently replaced with file storage on error.
- `BLOG_STORAGE=file`: explicit development/test fallback; uses `.data/blog-generator.json`, or `BLOG_DATA_DIR`. File mode is single-process only.
- Project connections: either an environment variable reference (`uriEnv`) or an AES-256-GCM encrypted address. `PROJECT_CONNECTION_SECRET` must remain stable and backed up. Admin responses never include encrypted or plaintext connection credentials.
- Supported live destination schema: Success Van MongoDB blog format. New projects using that schema can be connected through the dashboard. Other CMS schemas require an adapter; their address alone is insufficient.
- S3 images use permanent public HTTPS URLs compatible with Success Van's image allowlist. The bucket must permit public reads. Local SVG simulator covers are intentionally omitted from live media; use OpenAI image generation for a real featured image.
- `OPENAI_API_KEY`, `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`, supported-model lists and `GENERATION_PROVIDER` configure the AI adapter. Models and image options must be supported by your API account. Generate is an explicit paid action when OpenAI is selected. No site crawling is performed.

## Telegram and hosting

`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ENABLE_TELEGRAM_DELIVERY=true` and preview signing must be configured. In private chats, only the configured chat's owner can approve. Group chats require an explicit comma-separated `TELEGRAM_APPROVER_USER_IDS` allowlist. Callbacks are signed against the article, date, time, project and review revision. Forged or outdated buttons fail closed.

For a local Mac use `TELEGRAM_MODE=polling` and run exactly one worker. For hosting use `TELEGRAM_MODE=webhook`, set a random `TELEGRAM_WEBHOOK_SECRET`, and register `/api/webhooks/telegram` through Telegram's `setWebhook` with that `secret_token`. Polling and webhook modes are mutually exclusive. Webhook provisioning is a deployment operation; the app does not silently replace an existing bot webhook.

`APP_URL` must be a publicly reachable HTTPS origin for private previews to open on a phone. Local loopback preview links work only on the Mac running the app; the local launcher preserves an explicitly configured public HTTPS URL. Preview links expire after 14 days and never approve an article on GET.

For unattended publication, run `npm run worker` as a persistent service with automatic restart. Alternatively a scheduler can POST `{}` to `/api/runner/publication` using `RUNNER_SECRET`; `ENABLE_PUBLICATION_RUNNER=true` is required. Do not rely on an open browser to execute schedules. The runner touches only approved jobs owned by this application, never arbitrary destination posts.

## Compatibility and other endpoints

The existing Dot and direct-caller endpoints remain authenticated and project scoped. They create drafts only. The older `publication-approval` API records a separate inactive approval for mock compatibility; use the dashboard `/decision` API for the complete live approval/delivery flow. Mock results remain explicitly labelled simulation.

## Verification

```sh
npm test
npm run lint
npm run build
npm run verify:mongo
```

Unit/regression tests mock external services. The optional Mongo verification uses isolated temporary central/destination database names, validates durable archive writes and destination scheduling/idempotency/publication, then drops only those temporary databases. It never writes to the production `blogs` collection or calls OpenAI, Telegram or S3.

## Persistent services

A `Dockerfile` and `compose.yaml` run web and worker as separate restartable Node 22 services using the same `.env` and central MongoDB database. After setting a public HTTPS `APP_URL` and placing the web service behind your HTTPS reverse proxy, run `docker compose up --build -d`. Local environment files, private archives and build output are excluded from the image. Keep the environment/connection encryption key in the deployment's secret storage. Containers are supplied for deployment; they are not automatically deployed by setup.

## CheetahNova

`npm run setup:cheetahnova -- /path/to/chetahNova` registers the project, tests its destination, configures its own brand facts/prompts and links the direct caller using an independent secret. CheetahNova uses the same structured blog format with `mediaStorage=mongodb`, storing raster images in its own `blog_media` collection. Its public image route verifies the owning blog is published; unpublished media is never exposed. The destination site's updated blog routes must be deployed before posts appear on its live domain.

Only when a full dashboard reset is intended, add `--reset-dashboard`. This removes previous dashboard project/article records, preserves a private backup under `.data/backups`, and clears legacy sample records so migration cannot bring them back. It never deletes destination-site blogs, customers or other collections.

Generation failures have a same-record Retry generation action. Completed text and image stages are checkpointed; a retry continues from unfinished work and clears stale failure text only after successful progress. Reasoning-model effort defaults to low; request timeouts are bounded at120seconds. OpenAI generation remains an explicit paid action.

## Editorial strategy, media and weekly drafting

Each project's Content plan contains an editable keyword map, topic queue, registered pillar pages, target article length and1–4images. The default visual plan is one cover plus two inline illustrations. Supporting figures are placed beside relevant sections; cover images remain separate. Central MongoDB stores each image payload in its own private asset document, so a multi-image article does not exceed MongoDB's single-document limit. Final publication replaces all signed private URLs with permanent destination media URLs.

The SEO report counts complete primary/secondary phrases, shows their occurrence percentage and placement in title/introduction/headings, lists contextual internal links, and flags missing selected pillars or potentially repetitive wording. These are editorial checks; there is no universal target density, search-volume data or ranking guarantee. Keyword ideas are suggestions based on project facts and registered pages. Relevant descriptive links and natural language follow [Google's linking guidance](https://developers.google.com/search/docs/crawling-indexing/links-crawlable) and [spam policies](https://developers.google.com/search/docs/essentials/spam-policies).

The weekly plan generates1or2drafts at selected local weekdays/times. It uses unused topics, rotates keyword clusters and proposes a publication date the selected number of lead days later. Generation is billed through the configured OpenAI account; every completed draft is sent to Telegram and still requires explicit human publication approval. Pausing a plan stops future generation; it does not cancel already approved publications.

The worker reserves a unique project/time slot before external calls. Concurrent workers cannot create duplicate drafts for that slot. Completed image/text stages are checkpointed. Provider failures remain visible and are not automatically retried as a paid backfill; use Retry generation. Exhausted topic queues pause automatically. Slots older than72hours are skipped after downtime, preventing a burst of old paid jobs. Interrupted generations older than30minutes become retryable failures. Background drafting runs separately from approval polling and publication checks.

CheetahNova's initial strategy includes four verified service/pillar pages and24editable topic ideas. Use the dashboard to choose one or two articles per week, selected weekdays, generation time and lead time. Keep npm run worker or the Docker worker service running for future execution; the Mac must remain awake for a local plan. Hosted unattended schedules require deploying the web and worker services.

## Project-specific site intelligence

Site intelligence is stored per project. The researcher reads public HTML, robots.txt and same-site sitemap indexes, extracting actual page titles, descriptions, canonical URLs, headings, body evidence and internal links. It recognizes the site's www/non-www alias while rejecting other domains, private/reserved IP addresses, authenticated utility URLs, credentials and query strings. DNS addresses are validated and pinned on every request/redirect; scans have byte, request-time, concurrency and page limits. No credentials or connection strings are sent to OpenAI.

OpenAI turns this evidence into a business/service map, audience and tone, relevant article formats, observed content gaps, keyword hypotheses and verified pillar targets. It cannot invent service or pillar URLs: those fields are constrained to the crawled evidence and validated again. Existing user settings and registered pillar IDs are preserved when discovered ideas are merged. Scanned evidence is refreshed at the project's saved interval; current drafts and destination blog records are read before each generated article. Site research failure stops that generation and preserves the last successful snapshot. A per-project expiring lease prevents duplicate paid scans.

Before automatic generation, OpenAI proposes distinct article briefs against that project's site, destination drafts/published posts and Studio drafts. It considers services and reader intent rather than just consuming a fixed queue. Plans record their format, angle, keyword set, selected service/pillars, actual source URLs, closest existing content and explanation of their distinct value. Candidates flagged as overlapping, close title matches and concurrent reservations are rejected. The chosen outline, tone and source evidence feed the article writer; final title collisions and substantial copied site passages are checked before image generation. These checks reduce duplication but do not guarantee semantic originality or search rankings; human review remains required.

Use Content plan → Site intelligence → Analyze website with AI, or `npm run analyze:site -- PROJECT_ID --force`. This is a billed OpenAI action. The composer can choose a fresh topic automatically or accept a specific user topic. Weekly generation uses the same service-led planning path and continues beyond the old suggestion queue. Direct HTTP callers reserve before external research and checkpoint outside the archive lease. Project scope and publication approval remain enforced.

Limits are visible in the dashboard: the default scan samples up to40public pages (configurable10–80), retains discovered article URLs beyond the body sample and stops rather than silently ignoring inventories above1000records. This is observed site metadata/content plus AI editorial analysis. Search Console clicks/impressions, keyword volume, competition, backlinks and rank tracking are not inferred or fabricated. JavaScript-only text inaccessible in public server HTML may be absent from a scan.
