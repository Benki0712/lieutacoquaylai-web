// Worker cho lieutacoquaylai.com: trang web là file tĩnh (ASSETS);
// riêng /api/loi-nhan nhận lời nhắn người nghe và gửi email tới BENKI.
import { EmailMessage } from "cloudflare:email";

const FROM = "loinhan@lieutacoquaylai.com";
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SEC } });

function b64(s) {
  const b = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}
const wrap = s => s.replace(/.{1,76}/g, "$&\r\n").trim();
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, n);

// giới hạn mỗi máy 5 lời nhắn / 10 phút (bộ nhớ đệm theo từng trung tâm dữ liệu)
async function limited(ip) {
  const key = new Request("https://rl.lieutacoquaylai.com/" + encodeURIComponent(ip));
  const c = caches.default, hit = await c.match(key);
  const n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
  if (n >= 5) return true;
  await c.put(key, new Response(String(n + 1), { headers: { "cache-control": "max-age=600" } }));
  return false;
}

const ORIGINS = new Set(["https://lieutacoquaylai.com", "https://www.lieutacoquaylai.com", "https://lieutacoquaylai-web.vinhquangt890.workers.dev"]);
const SEC = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "strict-transport-security": "max-age=31536000; includeSubDomains" };

async function loiNhan(req, env) {
  if (req.method !== "POST") return json({ ok: false }, 405);
  // chỉ nhận lời nhắn gửi từ chính trang web (chặn trang lạ gửi hộ)
  const origin = req.headers.get("origin");
  if (!origin || !ORIGINS.has(origin)) return json({ ok: false }, 403);
  if (req.headers.get("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin") return json({ ok: false }, 403);
  const ct = req.headers.get("content-type") || "";
  if (!ct.includes("application/json")) return json({ ok: false }, 415);
  if (Number(req.headers.get("content-length") || 0) > 8000) return json({ ok: false }, 413);
  let d;
  try { d = await req.json(); } catch { return json({ ok: false }, 400); }
  if (d.hp) return json({ ok: true });                 // ô bẫy bot: giả vờ thành công
  if (typeof d.t === "number" && d.t < 3000) return json({ ok: true }); // gửi quá nhanh sau khi mở trang
  const msg = clean(d.message, 600), name = clean(d.name, 60);
  if (msg.length < 2) return json({ ok: false, err: "empty" }, 400);
  if (!env.MAIL || !env.MAIL_TO) return json({ ok: false, err: "inbox" }, 503);
  const ip = req.headers.get("cf-connecting-ip") || "x";
  if (await limited(ip)) return json({ ok: false, err: "rate" }, 429);

  const heard = Math.max(0, Math.min(15, parseInt(d.heard, 10) || 0));
  const when = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const body = [
    "Lời nhắn:", msg, "",
    "Tên: " + (name || "(không ghi tên)"),
    "Đã nghe: " + heard + "/15 bài",
    "Gửi lúc: " + when,
    "", "— Gửi từ ô \"Để lại lời nhắn\" trên lieutacoquaylai.com"
  ].join("\n");
  const subject = "Lời nhắn mới" + (name ? " từ " + name : "") + " · Liệu Ta Có Quay Lại";
  const raw = [
    `From: =?UTF-8?B?${b64("Web Liệu Ta Có Quay Lại")}?= <${FROM}>`,
    `To: ${env.MAIL_TO}`,
    `Subject: =?UTF-8?B?${b64(subject)}?=`,
    `Message-ID: <${crypto.randomUUID()}@lieutacoquaylai.com>`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(b64(body))
  ].join("\r\n");
  try {
    await env.MAIL.send(new EmailMessage(FROM, env.MAIL_TO, raw));
  } catch (e) {
    console.error("send_email", String(e));
    return json({ ok: false, err: "send" }, 502);
  }
  return json({ ok: true });
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === "/api/loi-nhan") return loiNhan(req, env);
    return env.ASSETS.fetch(req);
  }
};
