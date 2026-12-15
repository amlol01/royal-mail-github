/* Shared helpers for the fan site and admin */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rnd = a => a[Math.floor(Math.random() * a.length)];

async function api(method, url, body) {
  const opts = { method, headers: { "X-Palace": "1" }, credentials: "same-origin" };
  if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || "Something went wrong"); e.status = r.status; throw e; }
  return data;
}

function toast(msg, isErr) {
  const t = $("toast");
  t.textContent = msg; t.classList.toggle("err", !!isErr); t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 4000);
}

function avatarHtml(user, cls = "") {
  return user.avatarUrl
    ? `<img class="avatar ${cls}" src="${esc(user.avatarUrl)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="avatar ${cls}">${esc((user.displayName || "?")[0].toUpperCase())}</span>`;
}

const TIARA = `<svg class="tiara" viewBox="0 0 120 64" aria-hidden="true">
  <defs>
    <linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8e0"/><stop offset=".6" stop-color="#f3cd72"/><stop offset="1" stop-color="#d79b30"/></linearGradient>
    <radialGradient id="gem" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#ffe0f0"/><stop offset=".5" stop-color="#ff6fb5"/><stop offset="1" stop-color="#b3246c"/></radialGradient>
  </defs>
  <path d="M8 56 Q60 42 112 56 L108 30 L90 40 L80 15 L67 32 L60 8 L53 32 L40 15 L30 40 L12 30 Z" fill="url(#tg)" stroke="#c48a26" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M14 52 Q60 40 106 52" fill="none" stroke="#fff" stroke-width="1.4" opacity=".8"/>
  <circle cx="60" cy="9" r="6.5" fill="url(#gem)" stroke="#c48a26" stroke-width="1.2"/>
  <circle cx="40" cy="15" r="4" fill="url(#gem)" stroke="#c48a26"/><circle cx="80" cy="15" r="4" fill="url(#gem)" stroke="#c48a26"/>
  <circle cx="12" cy="30" r="3" fill="#cdb9ff" stroke="#c48a26"/><circle cx="108" cy="30" r="3" fill="#cdb9ff" stroke="#c48a26"/>
  <path d="M60 50 c-4-5-10-3-8 2 c1 3 8 7 8 7 s7-4 8-7 c2-5-4-7-8-2z" fill="url(#gem)" stroke="#c48a26" stroke-width="1"/>
</svg>`;

function mountDecor() {
  document.querySelectorAll(".tiara-slot").forEach(e => e.innerHTML = TIARA);
  const sp = document.createElement("div"); sp.className = "sparkles";
  for (let i = 0; i < 22; i++) {
    const s = document.createElement("span");
    s.textContent = rnd(["✦", "✧", "♡", "✦", "⋆"]);
    s.style.left = Math.random() * 100 + "vw"; s.style.top = Math.random() * 100 + "vh";
    s.style.fontSize = (8 + Math.random() * 14) + "px";
    s.style.animationDelay = (Math.random() * 4) + "s"; s.style.animationDuration = (3 + Math.random() * 4) + "s";
    sp.appendChild(s);
  }
  document.body.prepend(sp);
}
