"use strict";
const { test, before, after } = require("node:test");
const assert = require("node:assert");

process.env.RESEND_API_KEY = "test-key-not-real";
let sent = [];
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  if (String(url).startsWith("https://api.resend.com")) {
    sent.push({ url, opts, body: JSON.parse(opts.body) });
    return { ok: true, status: 200, json: async () => ({ id: "mock-1" }), text: async () => "" };
  }
  return realFetch(url, opts);
};

const { server } = require("../server.js");
let base;
before(async () => {
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function post(fields, headers = {}) {
  return fetch(`${base}/submit`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://formready.neocities.org", ...headers },
    body: new URLSearchParams(fields).toString(),
  });
}
const good = { Name: "Test Person", email: "person@example.com", Message: "Need a permit form.", _honey: "" };

test("health endpoint", async () => {
  const r = await fetch(`${base}/health`);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(await r.json(), { ok: true, mailConfigured: true, frequencyMailConfigured: true });
});

test("valid submission sends email to Proton and redirects with thanks", async () => {
  sent = [];
  const r = await post(good);
  assert.strictEqual(r.status, 303);
  assert.strictEqual(r.headers.get("location"), "https://formready.neocities.org/?sent=ok#contact");
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].url, "https://api.resend.com/emails");
  assert.deepStrictEqual(sent[0].body.to, ["gaspiracymedia@protonmail.com"]);
  assert.strictEqual(sent[0].body.reply_to, "person@example.com");
  assert.match(sent[0].body.text, /Need a permit form\./);
});

test("honeypot submission sends nothing but pretends success", async () => {
  sent = [];
  const r = await post({ ...good, _honey: "spam" });
  assert.strictEqual(r.headers.get("location"), "https://formready.neocities.org/?sent=ok#contact");
  assert.strictEqual(sent.length, 0);
});

test("invalid email is rejected without sending", async () => {
  sent = [];
  const r = await post({ ...good, email: "not-an-email" });
  assert.strictEqual(r.headers.get("location"), "https://formready.neocities.org/?sent=error#contact");
  assert.strictEqual(sent.length, 0);
});

test("foreign origin is forbidden", async () => {
  const r = await post(good, { Origin: "https://evil.example" });
  assert.strictEqual(r.status, 403);
});

// --- Frequency signup ---
let freqIp = 0;
function postFrequency(fields, headers = {}) {
  return fetch(`${base}/frequency-signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://gaspiracy.neocities.org", "X-Forwarded-For": `10.0.0.${++freqIp}`, ...headers },
    body: JSON.stringify(fields),
  });
}

test("frequency: valid signup emails Proton and returns JSON ok", async () => {
  sent = [];
  const r = await postFrequency({ phone: "+1 403 555 0100", email: "person@example.com" });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(await r.json(), { ok: true });
  assert.strictEqual(r.headers.get("access-control-allow-origin"), "https://gaspiracy.neocities.org");
  assert.strictEqual(sent.length, 1);
  assert.deepStrictEqual(sent[0].body.to, ["gaspiracymedia@protonmail.com"]);
  assert.match(sent[0].body.text, /\+1 403 555 0100/);
  assert.match(sent[0].opts.headers.Authorization, /^Bearer /);
});

test("frequency: phone-only signup works (email optional)", async () => {
  sent = [];
  const r = await postFrequency({ phone: "4035550100" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].body.reply_to, undefined);
});

test("frequency: missing phone rejected, nothing sent", async () => {
  sent = [];
  const r = await postFrequency({ email: "person@example.com" });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(sent.length, 0);
});

test("frequency: invalid email rejected, nothing sent", async () => {
  sent = [];
  const r = await postFrequency({ phone: "4035550100", email: "nope" });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(sent.length, 0);
});

test("frequency: honeypot pretends success, sends nothing", async () => {
  sent = [];
  const r = await postFrequency({ phone: "4035550100", _honey: "spam" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(sent.length, 0);
});

test("frequency: foreign origin forbidden", async () => {
  const r = await postFrequency({ phone: "4035550100" }, { Origin: "https://evil.example" });
  assert.strictEqual(r.status, 403);
});

test("frequency: CORS preflight from Neocities origin", async () => {
  const r = await fetch(`${base}/frequency-signup`, {
    method: "OPTIONS",
    headers: { Origin: "https://gaspiracy.neocities.org", "Access-Control-Request-Method": "POST" },
  });
  assert.strictEqual(r.status, 204);
  assert.strictEqual(r.headers.get("access-control-allow-origin"), "https://gaspiracy.neocities.org");
});
