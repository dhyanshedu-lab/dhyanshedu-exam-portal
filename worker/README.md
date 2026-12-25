# DhyanshEdu API Worker (`dhyanshedu-api`)

## Canonical source

`worker/index.js`, `worker/study.js` and `worker/fees.js` are the **single canonical source** for the `dhyanshedu-api` Cloudflare Worker.

The copies in `worker/src/` are kept in sync as byte-for-byte mirrors of `worker/*.js`. They remain only because `.github/workflows/validate.yml` still syntax-checks `worker/src/*.js`, and updating that workflow file needs a GitHub token with the `workflow` scope. `scripts/validate_worker_sql.py` validates the canonical `worker/*.js` files and fails if any `worker/src/*.js` copy drifts from them. Once `validate.yml` is pointed at `worker/*.js`, `worker/src/` can be removed.

`.github/workflows/worker-qa.yml` already checks `worker/*.js`.

`scripts/live_d1_schema_fixture.json` is a snapshot of the live production D1 schema (`dhyanshedu-portal-db`) used by `scripts/validate_worker_sql.py`. Refresh it from production when the live schema changes.

Deploying the Worker is a manual, reviewed step. Merging to `main` does not deploy the Worker.

## Production architecture

```
portal.dhyanshedu.com (Cloudflare Pages)
  -> dhyanshedu-api-proxy (service binding API)
    -> dhyanshedu-api
      -> D1 dhyanshedu-portal-db
      -> R2 dhyanshedu-files (STUDY_FILES_BUCKET, and DB1 on the same bucket)
      -> Supabase Auth (dhyanshedu-exam)
      -> Resend
```

Recorded 25 Dec 2026:

| Item | Current state |
| --- | --- |
| API Worker | `dhyanshedu-api` version 42, `13fcf94e-c96b-475a-b612-ad3f46a769cb`, 100% traffic |
| Direct `workers.dev` on `dhyanshedu-api` | Disabled |
| Observability logs | Enabled on `dhyanshedu-api` and `dhyanshedu-api-proxy` |
| Proxy | `dhyanshedu-api-proxy`, version `5ef5b24a-65d3-4c9e-899d-f6951be3927e`, binding `API` -> `dhyanshedu-api` |
| Portal frontend | Cloudflare Pages project `dhyanshedu-exam-portal`, https://portal.dhyanshedu.com |
| D1 | `dhyanshedu-portal-db`, binding `DB` |
| R2 | `dhyanshedu-files`, bindings `STUDY_FILES_BUCKET` and `DB1` |
| Auth | Supabase project `dhyanshedu-exam` |
| Email | Resend |

A different Worker, also named `dhyanshedu-exam-portal`, is a static asset Worker. It is not this API.

## Deploy

1. Change only the canonical files under `worker/*.js`, then copy the same bytes to `worker/src/*.js`.
2. Run the Worker checks locally:

```bash
node --check worker/index.js
node --check worker/study.js
node --check worker/fees.js
python scripts/validate_worker_sql.py
cd worker && node --test tests/*.test.mjs
```

3. Open a pull request and wait for **Validate portal JavaScript** and **Worker QA**.
4. After the pull request is merged, deploy `dhyanshedu-api` from `worker/*.js` as a separate reviewed step. Keep the existing bindings and secrets. Leave `workers.dev` disabled.
5. Verify through the proxy, not through `dhyanshedu-api.dhyanshedu.workers.dev`:
   - `GET https://dhyanshedu-api-proxy.dhyanshedu.workers.dev/api/health`
   - `GET https://dhyanshedu-api-proxy.dhyanshedu.workers.dev/api/public/fee-plans?country=IN`

## Rollback

Roll the Worker back immediately to the version that was serving traffic before the deploy:

```bash
npx wrangler rollback 13fcf94e-c96b-475a-b612-ad3f46a769cb --name dhyanshedu-api
```

`13fcf94e-c96b-475a-b612-ad3f46a769cb` is production version 42 as of 25 Dec 2026. After a later deploy, replace that id with the version that was live immediately before the deploy.

Cloudflare dashboard: `dhyanshedu-api` -> Deployments -> roll back to that version.

A rollback does not undo D1 rows or R2 objects. If `main` should match the rolled-back Worker, revert the merge commit:

```bash
git revert -m 1 <merge-commit-sha>
```

## Earlier release record

The notes below are the 22 Nov 2026 Worker version 28 release record. They are historical. They are not the current production version.

This branch captures the Cloudflare Worker modules for `dhyanshedu-api` and records the production release.

### Source reconciliation
- Compared the QA branch modules against the active Cloudflare Worker source before release.
- `fees.js` matched the active source exactly.
- Reconciled the intended fixes in `index.js` and `study.js`: the `/api/me` D1 binding mismatch and India Standard Time date-boundary handling.
- Preserved the existing D1, R2 and Supabase bindings through strict inheritance; no credentials or binding values were changed.

### Changes included in Worker version 28
- Strict ISO calendar-date validation rejects malformed and impossible dates.
- Shared substitute-coverage access with batch-level precedence over class/subject coverage.
- Substitute teachers can view the primary teacher's question bank only while an active matching coverage assignment applies; exam creation revalidates question ownership against the selected batch and coverage scope.
- Leave approval now requires complete coverage of every active batch assignment and every class/subject assignment. Duplicate and malformed scopes are rejected.
- Teacher workspace, study materials, assignments, exams, evaluation, grading, publishing, attachments and live-class access honor substitute coverage.
- India-local date comparisons use the explicit UTC+05:30 offset.

### Validation completed
- Worker version upload and Cloudflare compilation succeeded.
- All six existing bindings were verified on the candidate version.
- Read-only D1 checks accepted the revised question-bank queries and assignment-scope lookups; no database rows were changed.
- Seven focused coverage-completeness assertions passed in an isolated runtime harness.
- Regression tests for coverage completeness were added to the Worker QA test suite. Authenticated end-to-end testing has not been performed.

### Production deployment
- Worker version 28 was deployed to `dhyanshedu-api` at 100% traffic on 2026-11-22 07:21:51 UTC.
- Previous production version 26 remains available for rollback.
- No D1 migration, production login configuration change, or production data write was performed as part of this deployment.

### Deferred
- Admin, teacher and student authenticated end-to-end tests are deferred until the user is ready.
- Do not treat syntax, SQL parsing or the isolated helper assertions as a substitute for those end-to-end tests.
