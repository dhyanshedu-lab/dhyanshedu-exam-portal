# DhyanshEdu Exam Portal deployment

## What is live

The student, teacher and admin portal is the static frontend in this repository (`index.html`, `app.js`, `styles.css`).

- Production URL: https://portal.dhyanshedu.com
- Cloudflare Pages project: `dhyanshedu-exam-portal`
- Pages hostname: `dhyanshedu-exam-portal.pages.dev`
- Source repository: `dhyanshedu-lab/dhyanshedu-exam-portal`
- Production branch: `main`
- Build command: none (static HTML, CSS and JavaScript)
- Output directory: repository root

A separate Cloudflare Worker is also named `dhyanshedu-exam-portal`. It is a static Worker with no bindings. It is not the API. Do not deploy API code to it, and do not treat it as the production portal host. The production portal host is the Cloudflare Pages project above.

The public marketing site (`dhyanshedu.com`) is a different repository and a different host. Do not overwrite it from this deployment.

## Request path

```
portal.dhyanshedu.com  (Cloudflare Pages)
        |
        v
dhyanshedu-api-proxy   (Cloudflare Worker, service binding API)
        |
        v
dhyanshedu-api         (Cloudflare Worker)
        |
        +--> D1  dhyanshedu-portal-db
        +--> R2  dhyanshedu-files   (bindings STUDY_FILES_BUCKET and DB1)
        +--> Supabase Auth  project dhyanshedu-exam
        +--> Resend
```

The public website also calls `dhyanshedu-api-proxy` for fee plans and enquiries.

Current production API Worker, recorded 25 Dec 2026:

- Worker: `dhyanshedu-api`
- Version: 42, `13fcf94e-c96b-475a-b612-ad3f46a769cb` (100% of traffic)
- `workers.dev` is disabled on `dhyanshedu-api`. Direct `https://dhyanshedu-api.dhyanshedu.workers.dev` requests return 404. Callers use the proxy.
- Observability logs are enabled on `dhyanshedu-api` and `dhyanshedu-api-proxy`.
- Proxy version: `5ef5b24a-65d3-4c9e-899d-f6951be3927e`
- Proxy URL: https://dhyanshedu-api-proxy.dhyanshedu.workers.dev

## Worker source

The single canonical Worker source is `worker/index.js`, `worker/study.js` and `worker/fees.js`.

`worker/src/*.js` is kept as a byte-for-byte mirror of those files because `.github/workflows/validate.yml` still syntax-checks `worker/src/*.js`. `scripts/validate_worker_sql.py` validates the canonical `worker/*.js` files and fails if a `worker/src/*.js` copy drifts.

Merging to `main` updates the repository and redeploys the static Pages site. It does **not** deploy `dhyanshedu-api`. Deploying the Worker is a separate, reviewed step from `worker/*.js`.

## Deploy the static portal

1. Merge the reviewed change to `main`.
2. Cloudflare Pages builds the `dhyanshedu-exam-portal` project from `main`.
3. Confirm https://portal.dhyanshedu.com returns the expected page.

## Deploy the API Worker

1. Confirm `worker/src/*.js` matches `worker/*.js`.
2. Deploy `dhyanshedu-api` from the canonical `worker/*.js` files, keeping the existing bindings and secrets.
3. Do not enable `workers.dev` on `dhyanshedu-api` as part of a normal deploy.
4. Confirm the proxy health check and a fee-plan request still succeed:
   - `GET https://dhyanshedu-api-proxy.dhyanshedu.workers.dev/api/health`
   - `GET https://dhyanshedu-api-proxy.dhyanshedu.workers.dev/api/public/fee-plans?country=IN`

## Rollback

### Static portal (Cloudflare Pages)

In Cloudflare, open the `dhyanshedu-exam-portal` Pages project, open Deployments, and roll back to the previous production deployment. Or revert the merge on `main` and let Pages redeploy:

```bash
git checkout main
git pull origin main
git revert -m 1 <merge-commit-sha>
git push origin main
```

### API Worker

Instant rollback does not need a code revert first. Roll `dhyanshedu-api` back to the version that was live before the bad deploy.

Current production version, to return to if a later deploy fails:

```bash
npx wrangler rollback 13fcf94e-c96b-475a-b612-ad3f46a769cb --name dhyanshedu-api
```

The same rollback is available in Cloudflare under the `dhyanshedu-api` Worker deployments.

Previous versions kept for reference:

- Version 41: `08153eb3-4e77-43c1-9432-be9cef7b92ac`
- Version 40: `43b5d9aa-7470-4b72-aa95-d31bc71024f8`

A Worker rollback does not change D1 or R2 data. If the repository also needs to match the rolled-back Worker, revert the merge commit on `main` with `git revert -m 1 <merge-commit-sha>`.
