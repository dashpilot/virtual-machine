# Bunny Static Builder

Docker image voor [Bunny Magic Containers](https://docs.bunny.net/magic-containers): voer een GitHub-repo-URL in, bouw die als statische site, en upload de assets naar Bunny Storage.

## Wat het doet

1. Toont een web-UI op poort `80`
2. Clonet de opgegeven GitHub-repo
3. Detecteert Vite, Next.js (static export), Astro, Nuxt generate, Gatsby, Docusaurus, Eleventy, Hugo, MkDocs of plain HTML
4. Installeert dependencies en runt de build
5. Uploadt de output (`dist` / `build` / `out` / `public` / …) naar je Bunny Storage Zone

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `BUNNY_STORAGE_ZONE` | yes | Naam van je storage zone |
| `BUNNY_STORAGE_ACCESS_KEY` | yes | Storage zone password (FTP & API Access) |
| `BUNNY_STORAGE_REGION` | no | `de` (default), `ny`, `la`, `sg`, `syd`, `uk`, `se`, `br`, `jh` |
| `BUNNY_STORAGE_PATH` | no | Standaard remote prefix, bijv. `sites/docs` |
| `BUNNY_PULL_ZONE_URL` | no | CDN URL om na deploy te tonen, bijv. `https://mysite.b-cdn.net` |
| `GITHUB_TOKEN` | no | Voor private repos |
| `PORT` | no | Default `80` |

## Lokaal bouwen & draaien

```bash
docker build --platform linux/amd64 -t bunny-static-builder .

docker run --rm -p 8080:80 \
  -e BUNNY_STORAGE_ZONE=your-zone \
  -e BUNNY_STORAGE_ACCESS_KEY=your-password \
  -e BUNNY_STORAGE_REGION=de \
  -e BUNNY_PULL_ZONE_URL=https://your-pullzone.b-cdn.net \
  bunny-static-builder
```

Open http://localhost:8080

## Deploy naar Magic Containers

1. Push de image naar Docker Hub of GHCR (`linux/amd64`)
2. In bunny.net → Magic Containers → Add App / Add Container
3. Kies je image + tag
4. Zet de environment variables hierboven
5. Endpoint: container port `80` (CDN)

```bash
docker build --platform linux/amd64 -t ghcr.io/YOUR_USER/bunny-static-builder:latest .
docker push ghcr.io/YOUR_USER/bunny-static-builder:latest
```

## API

`GET /api/health` — storage-config status

`POST /api/deploy` — body:

```json
{
  "repoUrl": "https://github.com/owner/repo",
  "branch": "main",
  "remotePath": "optional/prefix"
}
```

Antwoord is een Server-Sent Events stream met build- en upload-logs.

## Opmerkingen

- Eén build tegelijk (queue) om CPU/geheugen in de container te begrenzen
- Next.js alleen als static export (`output: 'export'` → `out/`)
- Private GitHub-repos: zet `GITHUB_TOKEN`
