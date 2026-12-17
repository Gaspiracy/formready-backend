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
"use strict";
const http = require("node:http");

const ALLOWED_ORIGIN = "https://formready.neocities.org";
const SITE_URL = ALLOWED_ORIGIN + "/";
const TO_EMAIL = process.env.TO_EMAIL || "gaspiracymedia@protonmail.com";
const FROM_EMAIL = process.env.FROM_EMAIL || "FormReady <onboarding@resend.dev>";
const PORT = process.env.PORT || 3000;
const MAX_BODY = 32 * 1024;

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

function redirect(res, path) {
  res.writeHead(303, { Location: SITE_URL + path });
  res.end();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, mailConfigured: !!process.env.RESEND_API_KEY }));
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
module.exports = { server, sendEmail };
