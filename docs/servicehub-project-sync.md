# ServiceHub Project Sync

## Configuration

Set these server-side environment variables and restart the Warehouse application:

```dotenv
SERVICEHUB_API_URL=https://servicehub.example
SERVICEHUB_API_KEY=configure-through-your-secret-manager
SERVICEHUB_SYNC_ENABLED=false
```

Warehouse calls `GET {SERVICEHUB_API_URL}/api/integration/projects` with `X-API-Key`. `SERVICEHUB_API_KEY` in Warehouse must equal `WAREHOUSE_API_KEY` in ServiceHub. The key is never sent to the browser. Keep Sync disabled during first deployment and legacy-link review; set `SERVICEHUB_SYNC_ENABLED=true` only after approval and restart every application instance. If this flag is absent, configured installations retain their existing enabled behavior.

The upstream endpoint must return either an array or `{ "projects": [...] }`, where each item contains:

```json
{ "source_id": "26-1132", "detail": "Project description", "customer": "Customer / End User", "status": "Active" }
```

The endpoint must supply SOC records with at least one Project-type PO. Project mixed with Sale/MA/Subscription is included; SOCs without any Project type are excluded. Supported status values are Active/Closed (uppercase variants are also accepted). Requests time out after 15 seconds and responses are capped at 5 MiB / 10,000 records. Invalid or conflicting records fail the sync without partial database updates. No live ServiceHub credentials or API endpoint are included in this repository.

## Mapping

- `detail` -> existing `Project.name` / `projects.name`.
- `customer` -> existing `Project.customerName` / `projects.customer_name`.
- `status` -> ACTIVE or CLOSED.
- New records have no lead or members.
- `source_id` is the unique SOC number from ServiceHub, stored as nullable unique `Project.serviceHubSourceId`. A repeated sync matches by this identifier and updates name, customer and status while preserving local IDs, leads, members, descriptions and approvals.
- Different SOC numbers remain separate projects even when names/customers match. Conflicting duplicates of the same source ID reject the entire batch.
- Blank/whitespace details use `SOC {source_id}`. A later real description replaces the fallback on the next sync.
- Existing Warehouse projects without a source ID remain untouched; there is no automatic linking by name/customer. If an incoming new SOC matches an unlinked project's trimmed, Unicode-NFC-normalized name/customer pair, the entire sync fails with HTTP 409 `PROJECT_LINK_REQUIRED`, without partial writes. This guard prevents obvious duplicates but cannot identify renamed legacy projects: those need human review before first sync.
- Missing upstream rows are not deleted, unlinked or closed automatically.
- Apply Prisma migrations and regenerate Prisma Client before deploying this integration version. The source ID field is required in the upstream response.

## Numbering

Manual adds and imports share a PostgreSQL transaction advisory lock. IDs are generated on save as `P{YYMM}-{sequence}`, using the Gregorian month in Asia/Bangkok. Sequence starts at 01 each month, uses the highest existing numeric suffix rather than row count, and grows to 100+ without wrapping. Existing project IDs are never renumbered. The Add modal displays a read-only preview, not a reservation; concurrent saves or a month rollover can change the final ID.

## Database Change

Approved mapping uses a durable ServiceHub SOC identity, not name/customer as the permanent matching key. Migration `202612150001_servicehub_project_identity` adds nullable `projects.servicehub_source_id` with a unique index. Existing rows start with NULL; the migration does not guess or backfill links. Existing `projects.project_id` remains uniquely constrained. No `site` or generic `source` column or separate mapping table is added.

After linking, subsequent syncs update name, customer and status from ServiceHub while retaining the Warehouse UUID, Project ID, Lead, Team, description, approvals and linked transaction history.

## Access And UI

All authenticated `/project` visitors can trigger a sync from the configured trusted upstream, manually or automatically on page open. The API accepts no client-provided project data or upstream URL and enforces same-origin POST requests. Existing page/edit/approval permissions remain unchanged. Existing manual Lead requirements are retained; an Admin can fill imported projects' empty assignments.

The UI keeps its current projects visible during a failed sync, shows success/error notifications, and disables Sync when configuration is missing or the Sync flag is false. The API also rejects Sync while disabled; disabling only the button is not the enforcement. The read-only audit can still fetch ServiceHub data while Sync is disabled. Concurrent triggers within an instance share one in-flight operation; the database lock prevents duplicate creation across instances. No background scheduler is installed.

## Project List Filters And Search

Synced projects remain visible in Project Management immediately, but become selectable for requisitions only after at least one Lead Project and one Team Member are assigned. Both the request dropdown query and submission validation enforce this requirement, including for Admin/Storeman. Existing participation and ACTIVE-status restrictions still apply. Manual projects retain their existing behavior.

`/project` displays 25 rows per page after filtering/searching the entire loaded list. All projects includes pending approvals; Active selects ACTIVE only; Closed selects CLOSED and is the agreed "expired/finished" bucket, not a calculation from expiry dates. Search automatically covers project name, customer, Project ID, Lead and Team Member names without a field selector. Emails and status text are not searched. Multiple words must all match across these fields; quoted phrases stay within one field value. Exact matches rank above partial matches. Changing search text or status resets to page 1, and a smaller result set after sync/deletion clamps an obsolete page safely.

## Go-live Legacy-link Preflight

Do not open `/project` on a newly configured deployment before reviewing legacy rows: automatic sync is a write operation. Stop/drain all Warehouse instances or deploy with `SERVICEHUB_SYNC_ENABLED=false` on every instance first.

Run from the application checkout on the Go-live server, using that server's existing database and ServiceHub environment. Do not put credentials in command arguments or send `.env` files in chat:

```sh
npx --no-install tsx scripts/audit-servicehub-project-links.ts --out .artifacts/servicehub-links-before-deploy.json
```

Use the checkout's locked dependencies, including `tsx`; `--no-install` prevents downloading an unreviewed tool version. This script performs an authenticated GET against ServiceHub and a PostgreSQL `REPEATABLE READ`, `READ ONLY` transaction. It does not call the Sync endpoint, modify projects, set links, or run migrations. It can read the old schema before `servicehub_source_id` exists. The only output it writes is the local JSON report; an existing report is never overwritten. The report contains business data and must remain private and out of Git. Use a fresh filename for each run.

Report classifications:

- `alreadyLinked`: existing source IDs found upstream.
- `suggestedLinks`: exactly one unlinked Warehouse project and one unclaimed SOC share the same trimmed/NFC name/customer pair. These are suggestions requiring approval, not proof of identity.
- `ambiguous`: multiple possible projects/SOCs, or the candidate SOC is already linked elsewhere. Never pick the first row or merge automatically.
- `unmatchedLegacy`: no exact pair; these may be manual-only projects or SOCs whose name/customer changed. Review historical documents/SOC numbers manually. Do not infer links from approximate names, row order or generated Warehouse IDs.
- `staleLinks` / `duplicateLinks`: existing link problems requiring investigation.
- `newSourceCandidates`: source rows without a stored link or exact legacy match. They may still correspond to renamed legacy records, so review before approving creation.

`requiresReview=true` is expected whenever any legacy row or link problem exists. A report with no findings is not authorization to change production. Verify the reported database name/schema and snapshot timestamp first.

## Approved Backfill Procedure

1. Review every proposed pair and ambiguous/unmatched row with the project owner. Prepare an explicit list of Warehouse UUID -> ServiceHub `source_id`, plus a separate list of projects intentionally retained as manual-only. Preserve this approval privately.
2. Back up the production database through the approved operational process. Keep all app instances drained/Sync disabled; avoid concurrent Project edits and manual adds during cutover.
3. Apply approved migrations and generate Prisma Client. Check that `servicehub_source_id` exists and its unique index is active before linking.
4. Re-run the read-only report immediately before applying links. Revalidate each UUID/source ID one-to-one against the reviewed data. Abort on changed/ambiguous mappings.
5. Use a reviewed, parameterized backfill transaction with the same advisory lock `pg_advisory_xact_lock(53002027)`. Update only `servicehub_source_id` where the exact UUID still has a NULL source ID. Require exactly one affected row per approved mapping. Reject a source ID claimed by another row; roll back the entire transaction on any conflict. Do not update name/customer/status or replace IDs/members/transactions during the backfill itself. This audit script intentionally has no `--apply` mode; prepare the writer only after the actual production mapping is approved.
6. Re-run the audit. Check that approved links are present, no source is linked twice, and all remaining NULL rows are explicitly accepted as manual-only. Unrelated manual-only projects can stay unlinked. An exact name/customer collision with an unlinked manual project remains blocked until the ownership/duplicate issue is resolved; there is no silent override.
7. Enable Sync on all instances and restart. Run one supervised sync. Review created/updated/unchanged totals against the approved plan and verify that Warehouse IDs, Leads, Teams and historical transaction links are unchanged. If results differ, disable Sync and investigate before further use; do not delete/merge duplicates automatically.

## Deployment Verification

Follow the preflight/backfill sequence above before enabling auto-sync. Verify new IDs, blank assignments on new imports, updates of source-owned name/customer/status, repeated sync idempotency, preserved manual assignments/history, and concurrent manual additions. Test with a non-production ServiceHub endpoint first. This Warehouse change does not create or deploy the integration endpoint in ServiceHub itself.
