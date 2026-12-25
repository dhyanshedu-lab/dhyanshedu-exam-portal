import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { studentCanAccessExamPaper } from "../study.js";

// Minimal D1-compatible adapter over an in-memory SQLite database loaded with the
// captured live D1 schema, so the real Worker SQL runs unchanged.
function makeDb() {
  const db = new DatabaseSync(":memory:");
  const fixture = JSON.parse(readFileSync(new URL("../../scripts/live_d1_schema_fixture.json", import.meta.url), "utf8"));
  for (const item of fixture) if (item.sql) db.exec(item.sql);
  const wrap = (sql, args = []) => ({
    bind: (...a) => wrap(sql, a),
    async first() { return db.prepare(sql).get(...args) ?? null; },
    async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; },
    async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
  });
  return { db, DB: { prepare: (sql) => wrap(sql), async batch(stmts) { return Promise.all(stmts.map(s => s.run())); } } };
}

const STUDENT = "11111111-1111-4111-8111-111111111111";
const OTHER_STUDENT = "11111111-1111-4111-8111-222222222222";
const TEACHER = "22222222-2222-4222-8222-222222222222";
const ADMIN = "33333333-3333-4333-8333-333333333333";
const EXAM_FUTURE = "aaaaaaaa-0000-4000-8000-000000000001";
const EXAM_STARTED_SCHEDULED = "aaaaaaaa-0000-4000-8000-000000000002";
const EXAM_PUBLISHED = "aaaaaaaa-0000-4000-8000-000000000003";
const EXAM_PUBLISHED_FUTURE = "aaaaaaaa-0000-4000-8000-000000000004";
const FILE_FUTURE = "bbbbbbbb-0000-4000-8000-000000000001";
const FILE_STARTED = "bbbbbbbb-0000-4000-8000-000000000002";
const FILE_PUBLISHED = "bbbbbbbb-0000-4000-8000-000000000003";
const FILE_PUBLISHED_FUTURE = "bbbbbbbb-0000-4000-8000-000000000004";
const BATCH_A = "cccccccc-0000-4000-8000-00000000000a";
const BATCH_B = "cccccccc-0000-4000-8000-00000000000b";
const ASG_A = "dddddddd-0000-4000-8000-00000000000a";
const ASG_B = "dddddddd-0000-4000-8000-00000000000b";
const ASG_CLASS = "dddddddd-0000-4000-8000-00000000000c";
const ASG_DRAFT = "dddddddd-0000-4000-8000-00000000000d";
const ATT_A = "eeeeeeee-0000-4000-8000-00000000000a";
const ATT_B = "eeeeeeee-0000-4000-8000-00000000000b";
const ATT_CLASS = "eeeeeeee-0000-4000-8000-00000000000c";

const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();
const HOUR = 3600 * 1000;

function seed() {
  const { db, DB } = makeDb();
  db.exec(`
    INSERT INTO users(id,full_name,role,status) VALUES
      ('${STUDENT}','Student One','student','approved'),
      ('${OTHER_STUDENT}','Student Two','student','approved'),
      ('${TEACHER}','Teacher One','teacher','approved'),
      ('${ADMIN}','Admin One','admin','approved');
    INSERT INTO classes(id,class_name,academic_year) VALUES (8,'Class 8','2026'),(9,'Class 9','2026');
    INSERT INTO subjects(id,subject_name) VALUES (1,'Maths');
    INSERT INTO batches(id,batch_name,class_id,subject_id,batch_type,status) VALUES
      ('${BATCH_A}','8A',8,1,'group','active'),
      ('${BATCH_B}','8B',8,1,'group','active');
    INSERT INTO batch_students(id,batch_id,student_id,status) VALUES
      ('bs-1','${BATCH_A}','${STUDENT}','active'),
      ('bs-2','${BATCH_B}','${OTHER_STUDENT}','active');
    INSERT INTO batch_teachers(id,batch_id,teacher_id) VALUES ('bt-1','${BATCH_A}','${TEACHER}'),('bt-2','${BATCH_B}','${TEACHER}');
  `);
  const exam = db.prepare("INSERT INTO exams(id,title,class_id,subject_id,batch_id,created_by,duration_minutes,starts_at,ends_at,status) VALUES(?,?,8,1,?,?,60,?,?,?)");
  exam.run(EXAM_FUTURE, "Future scheduled", BATCH_A, TEACHER, iso(2 * HOUR), iso(3 * HOUR), "scheduled");
  exam.run(EXAM_STARTED_SCHEDULED, "Scheduled but started", BATCH_A, TEACHER, iso(-HOUR), iso(HOUR), "scheduled");
  exam.run(EXAM_PUBLISHED, "Published", BATCH_A, TEACHER, null, null, "published");
  exam.run(EXAM_PUBLISHED_FUTURE, "Published future start", BATCH_A, TEACHER, iso(2 * HOUR), iso(3 * HOUR), "published");
  const file = db.prepare("INSERT INTO exam_attachments(id,exam_id,uploaded_by,r2_object_key,file_name,mime_type,file_size_bytes) VALUES(?,?,?,?,?,?,100)");
  file.run(FILE_FUTURE, EXAM_FUTURE, TEACHER, "study-files/future", "future.pdf", "application/pdf");
  file.run(FILE_STARTED, EXAM_STARTED_SCHEDULED, TEACHER, "study-files/started", "started.pdf", "application/pdf");
  file.run(FILE_PUBLISHED, EXAM_PUBLISHED, TEACHER, "study-files/published", "published.pdf", "application/pdf");
  file.run(FILE_PUBLISHED_FUTURE, EXAM_PUBLISHED_FUTURE, TEACHER, "study-files/pubfuture", "pubfuture.pdf", "application/pdf");

  const asg = db.prepare("INSERT INTO assignments(id,title,class_id,subject_id,batch_id,teacher_id,status) VALUES(?,?,8,1,?,?,?)");
  asg.run(ASG_A, "Batch A homework", BATCH_A, TEACHER, "published");
  asg.run(ASG_B, "Batch B homework", BATCH_B, TEACHER, "published");
  asg.run(ASG_CLASS, "Class-wide homework", null, TEACHER, "published");
  asg.run(ASG_DRAFT, "Batch A draft", BATCH_A, TEACHER, "draft");
  const aa = db.prepare("INSERT INTO assignment_attachments(id,assignment_id,r2_object_key,file_name,mime_type,file_size_bytes) VALUES(?,?,?,?,?,100)");
  aa.run(ATT_A, ASG_A, "study-files/asg-a", "a.pdf", "application/pdf");
  aa.run(ATT_B, ASG_B, "study-files/asg-b", "b.pdf", "application/pdf");
  aa.run(ATT_CLASS, ASG_CLASS, "study-files/asg-c", "c.pdf", "application/pdf");

  const env = {
    DB,
    SUPABASE_URL: "https://supabase.example.test",
    SUPABASE_PUBLISHABLE_KEY: "test",
    STUDY_FILES_BUCKET: { async get(key) { return { body: "file:" + key }; } },
  };
  return { db, env };
}

// Route Supabase auth lookups to the user encoded in the bearer token.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const target = String(url);
  if (target.startsWith("https://supabase.example.test/auth/v1/user")) {
    const token = String(init?.headers?.Authorization || "").replace("Bearer ", "");
    return new Response(JSON.stringify({ id: token }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return realFetch(url, init);
};

function call(env, path, asUser, origin = "https://portal.dhyanshedu.com") {
  return worker.fetch(new Request("https://api.example.test" + path, { headers: { Authorization: "Bearer " + asUser, Origin: origin } }), env);
}

const downloadPath = (exam, file) => `/api/exams/${exam}/attachments/${file}/download`;

test("student exam list hides question papers for exams that have not started", async () => {
  const { env } = seed();
  const res = await call(env, "/api/student/exams", STUDENT);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.exams.length, 4, "exam rows themselves stay visible");
  const ids = body.attachments.map(a => a.id).sort();
  assert.deepEqual(ids, [FILE_STARTED, FILE_PUBLISHED].sort());
  for (const a of body.attachments) assert.deepEqual(Object.keys(a).sort(), ["exam_id", "file_name", "id"]);
});

test("student cannot download a scheduled exam paper before it starts (403)", async () => {
  const { env } = seed();
  for (const [exam, file] of [[EXAM_FUTURE, FILE_FUTURE], [EXAM_PUBLISHED_FUTURE, FILE_PUBLISHED_FUTURE]]) {
    const res = await call(env, downloadPath(exam, file), STUDENT);
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: "Exam paper is not available until the exam starts" });
  }
});

test("student can download the paper once the exam has started", async () => {
  const { env } = seed();
  for (const [exam, file] of [[EXAM_STARTED_SCHEDULED, FILE_STARTED], [EXAM_PUBLISHED, FILE_PUBLISHED]]) {
    const res = await call(env, downloadPath(exam, file), STUDENT);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("Content-Disposition"), /attachment/);
  }
});

test("student with an existing attempt can still access the paper", async () => {
  const { db, env } = seed();
  db.prepare("INSERT INTO exam_attempts(id,exam_id,student_id,status) VALUES('ffffffff-0000-4000-8000-000000000001',?,?,'in_progress')").run(EXAM_PUBLISHED_FUTURE, STUDENT);
  const list = await (await call(env, "/api/student/exams", STUDENT)).json();
  assert.ok(list.attachments.some(a => a.id === FILE_PUBLISHED_FUTURE));
  const res = await call(env, downloadPath(EXAM_PUBLISHED_FUTURE, FILE_PUBLISHED_FUTURE), STUDENT);
  assert.equal(res.status, 200);
});

test("student outside the batch still gets 404, not the paper", async () => {
  const { env } = seed();
  const res = await call(env, downloadPath(EXAM_PUBLISHED, FILE_PUBLISHED), OTHER_STUDENT);
  assert.equal(res.status, 404);
});

test("assigned teacher can still download a scheduled exam paper before it starts", async () => {
  const { env } = seed();
  const res = await call(env, downloadPath(EXAM_FUTURE, FILE_FUTURE), TEACHER);
  assert.equal(res.status, 200);
});

test("admin exam paper download behaves exactly as before", async () => {
  const { env } = seed();
  const res = await call(env, downloadPath(EXAM_FUTURE, FILE_FUTURE), ADMIN);
  assert.equal(res.status, 404);
});

test("studentCanAccessExamPaper rules", () => {
  const now = Date.parse("2026-12-25T12:00:00.000Z");
  assert.equal(studentCanAccessExamPaper({ status: "scheduled", starts_at: "2026-12-25T13:00:00.000Z" }, now), false);
  assert.equal(studentCanAccessExamPaper({ status: "scheduled", starts_at: "2026-12-25T11:00:00.000Z" }, now), true);
  assert.equal(studentCanAccessExamPaper({ status: "scheduled", starts_at: null }, now), false);
  assert.equal(studentCanAccessExamPaper({ status: "published", starts_at: null }, now), true);
  assert.equal(studentCanAccessExamPaper({ status: "published", starts_at: "2026-12-25T13:00:00.000Z" }, now), false);
  assert.equal(studentCanAccessExamPaper({ status: "closed", starts_at: null }, now), true);
  assert.equal(studentCanAccessExamPaper({ status: "draft", starts_at: null }, now), false);
  assert.equal(studentCanAccessExamPaper({ status: "scheduled", starts_at: "2026-12-25T13:00:00.000Z", attempt_id: "x" }, now), true);
});

test("student /api/my/assignments shows own batch and class-wide, not another batch in the same class", async () => {
  const { env } = seed();
  const res = await call(env, "/api/my/assignments", STUDENT);
  assert.equal(res.status, 200);
  const ids = (await res.json()).assignments.map(a => a.id).sort();
  assert.deepEqual(ids, [ASG_A, ASG_CLASS].sort());
  const other = await (await call(env, "/api/my/assignments", OTHER_STUDENT)).json();
  assert.deepEqual(other.assignments.map(a => a.id).sort(), [ASG_B, ASG_CLASS].sort());
});

test("student workspace assignment count uses the same batch scope", async () => {
  const { env } = seed();
  const res = await call(env, "/api/workspace", STUDENT);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).stats.assignments, 2);
});

test("teacher /api/my/assignments is unchanged", async () => {
  const { env } = seed();
  const ids = (await (await call(env, "/api/my/assignments", TEACHER)).json()).assignments.map(a => a.id).sort();
  assert.deepEqual(ids, [ASG_A, ASG_B, ASG_CLASS, ASG_DRAFT].sort());
});

test("assignment file downloads match the listing scope", async () => {
  const { env } = seed();
  assert.equal((await call(env, `/api/assignments/${ASG_A}/attachments/${ATT_A}/download`, STUDENT)).status, 200);
  assert.equal((await call(env, `/api/assignments/${ASG_CLASS}/attachments/${ATT_CLASS}/download`, STUDENT)).status, 200);
  assert.equal((await call(env, `/api/assignments/${ASG_B}/attachments/${ATT_B}/download`, STUDENT)).status, 404);
});

test("portal.dhyanshedu.com is allowed by index.js, study.js and fees.js responses", async () => {
  const { env } = seed();
  for (const path of ["/api/student/exams", "/api/student/assignments", downloadPath(EXAM_PUBLISHED, FILE_PUBLISHED)]) {
    const res = await call(env, path, STUDENT);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://portal.dhyanshedu.com", path);
  }
  const fee = await call(env, "/api/student/fees", STUDENT);
  assert.notEqual(fee.status, 404, "fee route handled by fees.js");
  assert.equal(fee.headers.get("Access-Control-Allow-Origin"), "https://portal.dhyanshedu.com");
  const unknown = await call(env, "/api/student/assignments", STUDENT, "https://evil.example");
  assert.equal(unknown.headers.get("Access-Control-Allow-Origin"), null);
});

test("ALLOWED_ORIGINS lists include portal.dhyanshedu.com in all three Worker modules", () => {
  for (const name of ["index.js", "study.js", "fees.js"]) {
    const src = readFileSync(new URL("../" + name, import.meta.url), "utf8");
    const lists = src.match(/\[[^\[\]]*"https:\/\/dhyanshedu-exam-portal\.pages\.dev"[^\[\]]*\]/g) || [];
    assert.ok(lists.length > 0, name);
    for (const list of lists) assert.ok(list.includes('"https://portal.dhyanshedu.com"'), name + " " + list);
    const mirror = readFileSync(new URL("../src/" + name, import.meta.url), "utf8");
    assert.equal(mirror, src, "worker/src/" + name + " matches worker/" + name);
  }
});
