# Deploying to Vercel + Turso

Nothing in the app is tied to one machine: battle state, per-side tokens,
and the turn lock all live in the database, and live updates are a
server-sent event stream that reads the database rather than any in-memory
bus, so it runs unchanged on serverless. The only production-specific
pieces are the Turso database and four environment variables.

## 1. Create the database

```sh
turso auth login
turso db create chooseyourfighter
turso db show chooseyourfighter --url          # -> libsql://...
turso db tokens create chooseyourfighter       # -> auth token
```

## 2. Load the schema

The Prisma CLI cannot talk to a `libsql://` URL directly, so the schema is
emitted as SQL and piped through the Turso shell:

```sh
TURSO_DB=chooseyourfighter npm run db:push:turso
```

For later schema changes, generate only the delta from a local database that
matches what production has, review it, then pipe it the same way:

```sh
DATABASE_URL=file:./prisma/dev.db npm run -s db:diff:turso > delta.sql
turso db shell chooseyourfighter < delta.sql
```

## 3. Seed the pool

Seeding makes no model calls, so this is free and takes a few seconds:

```sh
DB_PROVIDER=turso TURSO_URL=libsql://... TURSO_AUTH_TOKEN=... npm run db:seed
```

Re-running it later is safe: moves and statuses are upserted and only the
seed fighters themselves are recreated. It does wipe battles, so run it
before launch or during quiet hours.

## 4. Deploy

Push the repo to GitHub and import it in Vercel (framework preset: Next.js,
no build settings to change; `postinstall` runs `prisma generate`). Set
these environment variables on the project:

| Variable            | Value                                   |
| ------------------- | --------------------------------------- |
| `ANTHROPIC_API_KEY` | your key                                |
| `LLM_PROVIDER`      | `claude`                                |
| `DB_PROVIDER`       | `turso`                                 |
| `TURSO_URL`         | the `libsql://` URL from step 1         |
| `TURSO_AUTH_TOKEN`  | the token from step 1                   |

The two model-backed routes (`/api/battles/[id]/actions` and
`/api/fighters`) declare `maxDuration = 60`, the Hobby-plan ceiling; a turn
normally resolves in 2-6s.

`/api/battles/[id]/stream` also declares `maxDuration = 60`. Each stream
closes itself after 50s and the browser reconnects, so a battle tab open in
the foreground keeps one function running. While it waits it costs a cheap
query every 400ms. Hidden tabs drop the stream and fall back to polling.

### Migrations to apply

`20261128225840_general_feedback` (the general feedback table) is new:

```sh
MIGRATION=20261128225840_general_feedback TURSO_DB=chooseyourfighter npm run db:migrate:turso
```

## 5. Play

Open the deployed URL, draft, and either battle the AI or toggle "Challenge
a friend" and send the link. Each browser keeps its side's token in
localStorage, so a player can reload or reopen the link and keep their seat.

## Before opening it to strangers

- **Cost control.** Anyone can invent fighters and type any move, and each
  new fighter or move costs a few model calls. Add a rate limit on
  `/api/fighters` and `/api/battles/[id]/actions` (the sibling colurr project
  has a `rate-limiter.ts` worth porting) and set a spend cap on the API key.
- **Content moderation** is still future work; fighter and move text is sent
  to the model as-is.
- **Turso free tier** is generous for this (a battle is a few hundred rows),
  but the dev routes under `/api/dev` are already disabled outside
  development, so nothing can reset a production battle.
