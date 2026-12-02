# Draft Studio

A professional multi-project blog workspace: generate with OpenAI, keep drafts in a central MongoDB archive, review private previews, approve through Telegram, and schedule or publish to each project's database. The first live adapter follows Success Van's blog model and S3 media format.

```sh
npm ci
npm run setup:successvan -- /path/to/succesvanfinal
npm run editor
```

Requires Node.js 22.13+. The local launcher starts the dashboard and approval/publication worker. See [IMPLEMENTATION.md](./IMPLEMENTATION.md) for connections, environment variables, hosting and the approval workflow.

Tests: `npm test` · Code checks: `npm run lint` · Production build: `npm run build`.
