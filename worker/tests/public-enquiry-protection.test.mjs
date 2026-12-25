import test from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";

function makeEnv() {
  const inserts = [];
  const env = {
    DB: {
      prepare(sql) {
        const stmt = {
          args: [],
          bind(...args) { stmt.args = args; return stmt; },
          async run() { if (/INSERT INTO enquiries/i.test(sql)) inserts.push(stmt.args); return { success: true }; },
          async all() { return { results: [] }; },
          async first() { return null; },
        };
        return stmt;
      },
    },
  };
  return { env, inserts };
}

function enquiry(body, { origin = "https://dhyanshedu.com", ip = "203.0.113.10" } = {}) {
  const headers = { "Content-Type": "application/json", Origin: origin };
  if (ip) headers["CF-Connecting-IP"] = ip;
  return new Request("https://api.example.test/api/public/enquiries", { method: "POST", headers, body: JSON.stringify(body) });
}

const valid = { student_name: "Test Student", phone: "9876543210", email: "student@example.test", student_class: "8" };

test("portal.dhyanshedu.com can read public fee plans", async () => {
  const { env } = makeEnv();
  const res = await worker.fetch(new Request("https://api.example.test/api/public/fee-plans?country=IN", { headers: { Origin: "https://portal.dhyanshedu.com" } }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://portal.dhyanshedu.com");
});

test("unknown origins are still rejected", async () => {
  const { env } = makeEnv();
  const res = await worker.fetch(new Request("https://api.example.test/api/public/fee-plans?country=IN", { headers: { Origin: "https://evil.example" } }), env);
  assert.equal(res.status, 403);
});

test("a normal enquiry without honeypot fields is stored (backwards compatible)", async () => {
  const { env, inserts } = makeEnv();
  const res = await worker.fetch(enquiry(valid, { ip: "203.0.113.21" }), env);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).success, true);
  assert.equal(inserts.length, 1);
});

test("empty honeypot fields do not block a real enquiry", async () => {
  const { env, inserts } = makeEnv();
  const res = await worker.fetch(enquiry({ ...valid, website: "", company_url: "  " }, { ip: "203.0.113.22" }), env);
  assert.equal(res.status, 201);
  assert.equal(inserts.length, 1);
});

for (const field of ["website", "company_url"]) {
  test(`honeypot field ${field} silently drops spam without inserting`, async () => {
    const { env, inserts } = makeEnv();
    const res = await worker.fetch(enquiry({ ...valid, [field]: "http://spam.example" }, { ip: "203.0.113.23" }), env);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).success, true);
    assert.equal(inserts.length, 0);
  });
}

test("sixth enquiry from the same IP within 15 minutes is rate limited", async () => {
  const { env, inserts } = makeEnv();
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await worker.fetch(enquiry(valid, { ip: "198.51.100.7" }), env)).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  assert.equal(inserts.length, 5);
  const other = await worker.fetch(enquiry(valid, { ip: "198.51.100.8" }), env);
  assert.equal(other.status, 201);
});

test("requests without a client IP header are never rate limited", async () => {
  const { env, inserts } = makeEnv();
  for (let i = 0; i < 8; i++) assert.equal((await worker.fetch(enquiry(valid, { ip: null }), env)).status, 201);
  assert.equal(inserts.length, 8);
});
