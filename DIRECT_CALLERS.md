# Direct blog-generator callers

`POST /api/webhooks/direct` is the reusable server-to-server draft endpoint. It does not replace or weaken the Dot endpoint. Every caller has its own bearer secret and an explicit registered-project allowlist.

Server configuration uses `BLOG_GENERATOR_CALLERS_JSON`:

```json
{
  "cheetahnova": {
    "secret": "replace-with-an-independent-long-secret",
    "projectIds": ["registered-cheetahnova-project-id"]
  },
  "second-caller": {
    "secret": "replace-with-a-different-long-secret",
    "projectIds": ["that-callers-registered-project-id"]
  }
}
```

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

The service creates an unpublished draft through outline, article/FAQ/SEO, one image and editorial review. It returns reviewable SEO output, score, job state and a signed preview URL when configured. Replaying the same caller, project and delivery ID returns the existing job and never sends a second report. Telegram remains gated by the project flag and global delivery configuration. Publication approval and its one-shot runner remain separate; this endpoint never approves, schedules or publishes.

To onboard another app, register its project profile, add one caller entry with a new secret and allowed project IDs, then use the same endpoint. No endpoint code change is required.
