// FormReady contact-form backend. Zero dependencies (Node 18+).
// Accepts the form POST from https://formready.neocities.org, emails the
// submission to TO_EMAIL via the Resend API, then redirects back to the site.
//
// Env vars (set in the hosting dashboard, never in files):
//   RESEND_API_KEY  required to actually send mail
//   TO_EMAIL        default gaspiracymedia@protonmail.com
//   FROM_EMAIL      default "FormReady <onboarding@resend.dev>"
//                   (Resend's shared sender; works without a domain, but can
//                   only deliver to the Resend account owner's own address.
//                   Verify a domain in Resend to send from your own address.)
//   PORT            provided by the host
//
// Frequency signup (added for gaspiracy.neocities.org/frequency):
//   POST /frequency-signup  JSON or form-encoded { phone, email?, _honey? }
//   Uses the SAME RESEND_API_KEY as FormReady. Resend's shared sender
//   onboarding@resend.dev can only deliver to the Resend account
//   owner's own address, which is gaspiracymedia@protonmail.com, so
//   signups email there (Nikker's decision 2026-12-23).
//   FREQUENCY_TO_EMAIL  default gaspiracymedia@protonmail.com
"use strict";
const http = require("node:http");

const ALLOWED_ORIGIN = "https://formready.neocities.org";
const SITE_URL = ALLOWED_ORIGIN + "/";
const TO_EMAIL = process.env.TO_EMAIL || "gaspiracymedia@protonmail.com";
const FROM_EMAIL = process.env.FROM_EMAIL || "FormReady <onboarding@resend.dev>";
const PORT = process.env.PORT || 3000;
const MAX_BODY = 32 * 1024;
const FREQUENCY_ORIGIN = "https://gaspiracy.neocities.org";
const FREQUENCY_TO_EMAIL = process.env.FREQUENCY_TO_EMAIL || "gaspiracymedia@protonmail.com";
const FREQUENCY_FROM_EMAIL = process.env.FREQUENCY_FROM_EMAIL || "GaspiracyAI <onboarding@resend.dev>";

// Basic per-IP rate limit: 5 submissions per 10 minutes.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 10000) hits.clear();
  return recent.length > 5;
}

async function sendEmail({ name, email, message }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: [TO_EMAIL],
      reply_to: email,
      subject: `New FormReady request from ${name}`,
      text:
        `Name: ${name}\nEmail: ${email}\n\nJob details and forms needed:\n${message}\n\n` +
        `--\nSent by the FormReady contact form (${SITE_URL})`,
    }),
  });
  if (!res.ok) throw new Error(`Resend API ${res.status}: ${await res.text()}`);
  return res.json();
}

async function sendFrequencyEmail({ phone, email }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const payload = {
    from: FREQUENCY_FROM_EMAIL,
    to: [FREQUENCY_TO_EMAIL],
    subject: `New frequency signup: ${phone}`,
    text:
      `Phone: ${phone}\nEmail: ${email || "(none given)"}\n\n` +
      `--\nSent by the GaspiracyAI frequency signup form (${FREQUENCY_ORIGIN}/frequency)`,
  };
  if (email) payload.reply_to = email;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Resend API ${res.status}: ${await res.text()}`);
  return res.json();
}

function json(res, status, obj, cors) {
  const headers = { "Content-Type": "application/json" };
  if (cors) headers["Access-Control-Allow-Origin"] = FREQUENCY_ORIGIN;
  res.writeHead(status, headers);
  res.end(JSON.stringify(obj));
}

function redirect(res, path) {
  res.writeHead(303, { Location: SITE_URL + path });
  res.end();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, mailConfigured: !!process.env.RESEND_API_KEY, frequencyMailConfigured: !!process.env.RESEND_API_KEY }));
  }

  if (url.pathname === "/frequency-signup") {
    const origin = req.headers.origin || "";
    const referer = req.headers.referer || "";
    const fromPage = origin === FREQUENCY_ORIGIN || referer.startsWith(FREQUENCY_ORIGIN + "/");
    if (req.method === "OPTIONS") {
      if (!fromPage) { res.writeHead(403); return res.end(); }
      res.writeHead(204, {
        "Access-Control-Allow-Origin": FREQUENCY_ORIGIN,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      });
      return res.end();
    }
    if (req.method !== "POST") return json(res, 404, { ok: false, error: "not_found" });
    if (!fromPage) return json(res, 403, { ok: false, error: "forbidden" });
    const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
    if (rateLimited(ip)) return json(res, 429, { ok: false, error: "rate_limited" }, true);
    let body = "";
    req.on("data", (chunk) => { body += chunk; if (body.length > MAX_BODY) req.destroy(); });
    req.on("end", async () => {
      let f;
      try {
        f = (req.headers["content-type"] || "").includes("application/json")
          ? JSON.parse(body || "{}")
          : Object.fromEntries(new URLSearchParams(body));
      } catch { return json(res, 400, { ok: false, error: "bad_request" }, true); }
      // Honeypot: pretend success, send nothing.
      if (String(f._honey || "").trim()) return json(res, 200, { ok: true }, true);
      const phone = String(f.phone || "").trim().slice(0, 32);
      const email = String(f.email || "").trim().slice(0, 200);
      const digits = phone.replace(/\D/g, "");
      const phoneOk = /^\+?[\d\s().-]+$/.test(phone) && digits.length >= 7 && digits.length <= 15;
      const emailOk = !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if (!phoneOk) return json(res, 400, { ok: false, error: "phone_required" }, true);
      if (!emailOk) return json(res, 400, { ok: false, error: "email_invalid" }, true);
      try {
        await sendFrequencyEmail({ phone, email });
        json(res, 200, { ok: true }, true);
      } catch (err) {
        console.error("frequency send failed:", err.message);
        json(res, 502, { ok: false, error: "send_failed" }, true);
      }
    });
    return;
  }

  if (req.method !== "POST" || url.pathname !== "/submit") {
    res.writeHead(404, { "Content-Type": "text/plain" });
    return res.end("Not found");
  }

  // Only accept posts that come from the FormReady page itself.
  const origin = req.headers.origin || "";
  const referer = req.headers.referer || "";
  if (origin !== ALLOWED_ORIGIN && !referer.startsWith(ALLOWED_ORIGIN + "/")) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    return res.end("Forbidden");
  }

  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (rateLimited(ip)) return redirect(res, "?sent=error#contact");

  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > MAX_BODY) req.destroy();
  });
  req.on("end", async () => {
    const f = new URLSearchParams(body);
    // Honeypot: bots fill the hidden field. Pretend success, send nothing.
    if ((f.get("_honey") || "").trim()) return redirect(res, "?sent=ok#contact");

    const name = (f.get("Name") || "").trim().slice(0, 200);
    const email = (f.get("email") || "").trim().slice(0, 200);
    const message = (f.get("Message") || "").trim().slice(0, 5000);
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!name || !emailOk || !message) return redirect(res, "?sent=error#contact");

    try {
      await sendEmail({ name, email, message });
      redirect(res, "?sent=ok#contact");
    } catch (err) {
      console.error("send failed:", err.message);
      redirect(res, "?sent=error#contact");
    }
  });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`formready-backend listening on ${PORT}`));
}
module.exports = { server, sendEmail, sendFrequencyEmail };
