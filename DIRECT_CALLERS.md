# Direct blog-generator callers

`POST /api/webhooks/direct` is the reusable server-to-server draft endpoint. It does not replace or weaken the Dot endpoint. Every caller has its own bearer secret and an explicit registered-project allowlist.

Caller credentials are stored as SHA-256 token hashes in the central direct_callers collection, together with the permitted project IDs. No per-caller environment registry is required. Existing callers are preserved by the project-connection migration. Optional project import scripts register a caller without changing the generator service environment.

Callers send `X-Blog-Caller`, `Authorization: Bearer ...`, and one or up to five requests:

```json
{
  "requests": [{
    "deliveryId": "caller-stable-request-id",
    "projectId": "registered-cheetahnova-project-id",
    "prompt": "A bounded article topic",
    "desiredPublicationDate": "2026-12-15"
  }]
}
```

The service creates an unpublished draft through outline, article/FAQ/SEO, the project image set and editorial review. It returns reviewable SEO output, score, job state and a signed preview URL when configured. Replaying the same caller, project and delivery ID returns the existing job and never sends a second report. Telegram remains gated by the project flag and global delivery configuration. Publication approval and its one-shot runner remain separate; this endpoint never approves, schedules or publishes.

To onboard another app, register its project profile, add one caller entry with a new secret and allowed project IDs, then use the same endpoint. No endpoint code change is required.
