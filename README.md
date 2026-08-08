# music-sheets-api

## Install

Use the lockfile for repeatable installs:

```bash
npm ci
```

If you are updating dependencies, use `npm install` so the lockfile is refreshed. For normal deployments and CI, keep using `npm ci`.

## Run locally

1. Copy `.env.example` to `.env`.
2. Fill in the database credentials.
3. Start the API:

```bash
npm start
```

The app listens on `HOST` and `PORT`. Defaults are `0.0.0.0:3000`.

## Run with Docker

```bash
docker compose up --build
```

The Docker image installs dependencies with `npm ci --omit=dev`, so builds are pinned to the versions in `package-lock.json`.

## Environment variables

`HOST`, `PORT`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_CONNECTION_LIMIT`, `MYSQL_ROOT_PASSWORD`