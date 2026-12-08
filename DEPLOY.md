# Deploy Codebase Storyteller

Frontend → **Vercel**  
Backend → **Railway** (already done)

## Railway checklist (backend)

Confirm these on the Railway backend service:

| Item | Value |
|---|---|
| Root directory | `backend` |
| Builder | Dockerfile |
| Start | `uvicorn main:app --host 0.0.0.0 --port $PORT` (Dockerfile already does this) |
| Volume | mounted at `/data` |
| Health | `/health` |

Required variables:

```text
DATABASE_URL=postgresql+asyncpg://...
LLM_API_KEY=gsk_...
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_MODEL=openai/gpt-oss-20b
LLM_REASONING_EFFORT=low
CHROMA_PERSIST_DIR=/data/chroma
HF_HOME=/data/hf
PRELOAD_AI_MODELS=true
ENV=production
CORS_ORIGINS=*
```

Optional:

```text
MAX_GRAPH_FILES=2000
MAX_EMBED_CHUNKS=2500
```

`CORS_ORIGINS=*` lets the Vercel frontend call the API (required — browsers block cross-origin without it). After deploy, open:

`https://YOUR-RAILWAY-APP.up.railway.app/docs`

---

## Vercel (frontend) — step by step

1. Push this repo to GitHub (if not already).
2. Go to [vercel.com](https://vercel.com) → **Add New Project** → import the repo.
3. Configure the project:
   - **Framework Preset:** Vite
   - **Root Directory:** `frontend`  ← important
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. **Environment Variables** → add:

   | Name | Value |
   |---|---|
   | `VITE_API_URL` | `https://YOUR-RAILWAY-APP.up.railway.app` |

   No trailing slash.

5. Deploy.
6. Open the Vercel URL and analyse a small repo (e.g. `pallets/click`).

### After the first Vercel URL exists

On Railway, you can also set:

```text
CORS_ORIGINS=https://your-app.vercel.app
```

Not required for `*.vercel.app` previews (regex already allows them), but useful for a custom domain.

### Future pushes

- Change `frontend/**` → push → Vercel redeploys
- Change `backend/**` → push → Railway redeploys
- Change `VITE_API_URL` → update Vercel env → redeploy frontend

## Local still works

Leave `VITE_API_URL` unset locally. Vite proxies `/api` to the backend via `VITE_PROXY_TARGET`.
