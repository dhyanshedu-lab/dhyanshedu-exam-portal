import json
import re
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
fixture = json.loads((ROOT / "scripts/live_d1_schema_fixture.json").read_text())

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = OFF")
for table in fixture:
    db.execute(table["sql"])

# The fixture in scripts/live_d1_schema_fixture.json is a snapshot of the live production
# D1 schema (dhyanshedu-portal-db), refreshed 2026-12-25, and already includes every applied
# migration through 0008 (enquiries.course_interest, the global monthly fee_plans columns and
# refund_requests). Re-apply later additive migrations idempotently only if a future snapshot
# predates them; columns/tables that already exist are skipped.
ADDITIVE_MIGRATIONS = (
    "0003_fee_management.sql",
    "0004_exam_answer_feedback.sql",
    "0005_exam_attachments.sql",
    "0006_teacher_leave_student_progress.sql",
    "0007_enquiry_course_interest.sql",
    "0008_global_monthly_fee_catalog.sql",
)

def apply_additive(sql_text):
    """Run a migration statement by statement, skipping objects that already exist."""
    statement = ""
    for line in sql_text.splitlines(keepends=True):
        statement += line
        if sqlite3.complete_statement(statement):
            try:
                db.execute(statement)
            except sqlite3.OperationalError as exc:
                message = str(exc).lower()
                if "duplicate column name" not in message and "already exists" not in message:
                    raise
            statement = ""

for migration_name in ADDITIVE_MIGRATIONS:
    apply_additive((ROOT / "migrations" / migration_name).read_text())

# Seed the minimal parent rows needed for SQLite to compile INSERT/UPSERT statements.
# EXPLAIN never executes a statement, so no test data is written to any live database.
sources = [
    # worker/*.js is the single canonical Worker source (matches deployed dhyanshedu-api).
    ROOT / "worker/index.js",
    ROOT / "worker/fees.js",
    ROOT / "worker/study.js",
]

# .github/workflows/validate.yml still syntax-checks the legacy worker/src/*.js copies.
# Until that workflow is repointed, fail if those copies drift from the canonical files.
MIRRORS = ("index.js", "study.js", "fees.js")
drifted = [
    name for name in MIRRORS
    if (ROOT / "worker/src" / name).exists()
    and (ROOT / "worker/src" / name).read_bytes() != (ROOT / "worker" / name).read_bytes()
]
if drifted:
    raise SystemExit(
        "worker/src drift detected: "
        + ", ".join(f"worker/src/{n} differs from worker/{n}" for n in drifted)
        + ". worker/*.js is canonical; copy it over worker/src/ or remove worker/src/."
    )
prepared = []
pattern = re.compile(r"\.prepare\(\s*(\"(?:\\.|[^\"\\])*\")\s*\)", re.S)
for source_path in sources:
    source = source_path.read_text()
    for match in pattern.finditer(source):
        sql = json.loads(match.group(1))
        if "${" in sql:
            continue
        prepared.append((source_path.relative_to(ROOT).as_posix(), sql))

errors = []
for source_name, sql in prepared:
    try:
        db.execute("EXPLAIN " + sql, [None] * sql.count("?"))
    except sqlite3.Error as exc:
        errors.append((source_name, sql, str(exc)))

if errors:
    for source_name, sql, error in errors:
        print(f"SQL compatibility failure in {source_name}: {error}\\n  {sql}")
    raise SystemExit(f"{len(errors)} of {len(prepared)} prepared SQL statements failed schema validation.")

print(f"Validated {len(prepared)} prepared SQL statements against {len(fixture)} live D1 table/view definitions (production snapshot, migrations through 0008).")
