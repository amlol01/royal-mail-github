import { mountRoyalMail } from "./lib/royal-mail.js";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./lib/db.js";
import * as oauth from "./lib/oauth.js";
import * as xe from "./lib/x-engagement.js";

/* ---------------------------------------------------------------- setup */
const ROOT = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(ROOT, ".env")); } catch { /* no .env yet */ }

const PORT = +process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const SECURE = BASE_URL.startsWith("https://");
const PUBLIC = path.join(ROOT, "public");
// Everything that must survive a redeploy (accounts, settings, uploads). On a host, point DATA_DIR at a persistent disk/volume.
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const UPLOADS = path.join(DATA, "uploads");
const MAX_UPLOAD_MB = Math.max(1, +process.env.MAX_UPLOAD_MB || 200);
const PROD = process.env.NODE_ENV === "production";
if (PROD && !SECURE) console.warn("⚠ NODE_ENV=production but BASE_URL is not https://. Logins and cookies are not protected.");
if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 12) console.warn("⚠ ADMIN_PASSWORD is short. Use 12+ characters (a long phrase is best).");
const CONFIG_FILE = path.join(DATA, "config.json");

fs.mkdirSync(DATA, { recursive: true });
const DEFAULTS = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "default-config.json"), "utf8"));
// Fill in settings added by newer versions, without touching what the admin already set
function withDefaults(c) {
  const out = { ...DEFAULTS, ...c };
  for (const k of ["points", "session", "intensityTable", "tierPoints", "intensity", "audio", "throne", "coinDrop", "popups", "penalties"])
    out[k] = { ...DEFAULTS[k], ...(c[k] || {}) };
  delete out.coinDrop.perDay;
  delete out.youpayUrl;            // tributes moved from YouPay to Throne
  return out;
}
const saveConfig = c => { CONFIG = withDefaults(c); fs.writeFileSync(CONFIG_FILE, JSON.stringify(CONFIG, null, 2)); };
let CONFIG;
saveConfig(fs.existsSync(CONFIG_FILE) ? JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) : DEFAULTS);

const db = openDb(path.join(DATA, "palace.db"));
const now = () => Date.now();
const localDay = t => new Date(t).toLocaleDateString("sv-SE");   // YYYY-MM-DD, server local time
const today = () => localDay(now());
const thisMonth = () => today().slice(0, 7);
const q = (sql) => db.prepare(sql);
function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const result = fn(); db.exec("COMMIT"); return result; }
  catch (err) { db.exec("ROLLBACK"); throw err; }
}
function tributeTotal(uid) {
  return q("SELECT COALESCE(SUM(ROUND(amount*100)),0) AS cents FROM tributes WHERE user_id=?").get(uid).cents / 100;
}
// One-time migration: credit historical entries exactly once.
transaction(() => {
  for (const u of q("SELECT id FROM users WHERE tribute_rewards_migrated=0").all()) {
    const n = Math.floor(tributeTotal(u.id));
    if (n) {
      q("UPDATE users SET points=points+? WHERE id=?").run(n,u.id);
      q("INSERT INTO devotion_log(user_id,ts,text,points) VALUES(?,?,?,?)").run(u.id,now(),"Historical tribute credit",n);
    }
    q("UPDATE users SET tribute_rewards_migrated=1 WHERE id=?").run(u.id);
  }
});

/* ------------------------------------------------------- admin bootstrap */
if (!q("SELECT 1 FROM users WHERE role='admin'").get()) {
  const u = process.env.ADMIN_USERNAME, p = process.env.ADMIN_PASSWORD;
  if (u && p && p.length >= 10) {
    q("INSERT INTO users(role,username,password_hash,display_name,consent_at,created_at) VALUES('admin',?,?,?,?,?)")
      .run(u, hashPw(p), CONFIG.name || "Princess", now(), now());
    console.log(`👑 Admin account "${u}" created.`);
  } else {
    console.warn("⚠ No admin account yet: set ADMIN_USERNAME and ADMIN_PASSWORD (10+ characters) in .env, then restart.");
  }
}

/* ------------------------------------------------------- auth helpers */
function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${crypto.scryptSync(pw, salt, 64).toString("hex")}`;
}
// Unknown usernames are checked against a dummy hash, so the response time doesn't reveal which usernames exist
const DUMMY_HASH = hashPw(crypto.randomBytes(16).toString("hex"));
function checkPw(pw, stored) {
  const real = !!stored;
  const [, s, h] = (stored || DUMMY_HASH).split("$");
  const calc = crypto.scryptSync(pw, Buffer.from(s, "hex"), 64);
  return crypto.timingSafeEqual(calc, Buffer.from(h, "hex")) && real;
}
const sha = t => crypto.createHash("sha256").update(t).digest("hex");
const COOKIE = "palace_sid";
const cookieOpts = { httpOnly: true, sameSite: "lax", secure: SECURE, path: "/" };

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  q("INSERT INTO sessions VALUES(?,?,?)").run(sha(token), userId, now() + 30 * 864e5);
  res.cookie(COOKIE, token, { ...cookieOpts, maxAge: 30 * 864e5 });
}
function getCookie(req, name) {
  const c = (req.headers.cookie || "").split(/;\s*/).find(x => x.startsWith(name + "="));
  try { return c ? decodeURIComponent(c.slice(name.length + 1)) : null; } catch { return null; }
}

// Simple in-memory rate limiter: true when `key` was hit more than `max` times in `windowMs`
const attempts = new Map();
function tooMany(key, max = 10, windowMs = 15 * 60e3) {
  const a = attempts.get(key) || { n: 0, t: now() };
  if (now() - a.t > windowMs) { a.n = 0; a.t = now(); }
  a.n++; attempts.set(key, a);
  return a.n > max;
}
const clearHits = key => attempts.delete(key);
const overLimit = (key, max) => (attempts.get(key)?.n || 0) >= max && now() - attempts.get(key).t <= 15 * 60e3;

// Housekeeping every hour: expired sessions, old login states, old rate-limit entries
setInterval(() => {
  q("DELETE FROM sessions WHERE expires<?").run(now());
  q("DELETE FROM oauth_states WHERE created<?").run(now() - 10 * 60e3);
  for (const [k, a] of attempts) if (now() - a.t > 60 * 60e3) attempts.delete(k);
}, 60 * 60e3).unref();
setInterval(() => settlePledges(), 5 * 60e3).unref();   // penalty deadlines, every 5 minutes

/* ------------------------------------------------------- shapes */
const getUser = id => q("SELECT * FROM users WHERE id=?").get(id);
const bool = v => v == null ? null : !!v;

function tierOf(u) {
  const tiers = CONFIG.fanslyTiers || [], map = CONFIG.discordRoleTiers || {};
  const roles = u.discord_roles ? JSON.parse(u.discord_roles) : [];
  const fromRoles = roles.map(r => map[r]).filter(Boolean);
  const all = [u.fansly_tier, ...fromRoles].filter(Boolean);
  if (!all.length) return null;
  const best = all.sort((a, b) => tiers.indexOf(b) - tiers.indexOf(a))[0];
  return { name: best, source: best === u.fansly_tier ? "verified" : "discord-role" };
}

function meJson(u) {
  return {
    id: u.id, role: u.role, username: u.username, displayName: u.display_name, avatarUrl: u.avatar_url, bio: u.bio,
    hasPassword: !!u.password_hash, createdAt: u.created_at,
    fansly: { username: u.fansly_username, tier: u.fansly_tier },
    throneUsername: u.throne_username, xName: u.x_name, discordName: u.discord_name,
    tier: tierOf(u),
    discord: u.discord_id ? { username: u.discord_username, inServer: bool(u.discord_in_server), checkedAt: u.discord_checked_at } : null,
    x: u.x_id ? { username: u.x_username, follows: bool(u.x_follows), checkedAt: u.x_checked_at } : null,
    stats: { points: Math.max(0, u.points), tasksDone: u.tasks_done, meltMin: u.melt_min, streak: u.streak },
    log: q("SELECT ts,text,points FROM devotion_log WHERE user_id=? ORDER BY ts DESC LIMIT 50").all(u.id),
    xClaims: q("SELECT tweet_id AS tweetId, action FROM x_claims WHERE user_id=?").all(u.id),
    pledges: q("SELECT * FROM pledges WHERE user_id=? AND (status='active' OR closed_at>?) ORDER BY status='active' DESC, deadline ASC LIMIT 20")
      .all(u.id, now() - 7 * 864e5).map(pledgeJson),
    penaltyOpt: !!u.penalty_opt,
    coins: coinsLeft(u)
  };
}

/* Lifetime earned coins; spending never resets. */
function coinsLeft(u) {
  const tributes = tributeTotal(u.id);
  const earned = Math.floor(tributes / 5 + Math.max(0, u.points) / 50 + 1e-9);
  return { left: Math.max(0, earned - u.coin_spent_total), earned, used: u.coin_spent_total };
}

/* Daily visit bonus + monthly tier blessing, given lazily when the fan opens the site */
function grantPerks(uid) {
  const msgs = [];
  let u = getUser(uid);
  if (u.role !== "fan") return msgs;
  const before = q("SELECT COUNT(*) AS n FROM pledges WHERE user_id=? AND status='failed'").get(uid).n;
  settlePledges(uid);
  const missed = q("SELECT COUNT(*) AS n FROM pledges WHERE user_id=? AND status='failed'").get(uid).n - before;
  if (missed > 0) msgs.push(`⚠️ You missed ${missed === 1 ? "a decree's" : missed + " decrees'"} deadline. See your Tasks tab.`);
  if (u.last_visit_day !== today()) {
    q("UPDATE users SET last_visit_day=? WHERE id=?").run(today(), uid);
    const n = +CONFIG.points.dailyVisit || 0;
    if (n > 0) { addPoints(uid, n, "Daily visit to the palace"); msgs.push(`+${n} for your daily visit 💗`); }
  }
  u = getUser(uid);
  const t = tierOf(u);
  if (t && u.tier_award_month !== thisMonth()) {
    q("UPDATE users SET tier_award_month=? WHERE id=?").run(thisMonth(), uid);
    const n = +(CONFIG.tierPoints || {})[t.name] || 0;
    if (n > 0) { addPoints(uid, n, `Monthly ${t.name} blessing`); msgs.push(`+${n} monthly ${t.name} blessing 👑`); }
  }
  return msgs;
}

const canSee = (u, m) => !(m.minPoints > 0) || (u && (u.role === "admin" || u.points >= m.minPoints));

function saveProvider(uid, p, info) {
  if (p === "discord") {
    q(`UPDATE users SET discord_id=?, discord_username=?, discord_in_server=?, discord_roles=?, discord_checked_at=?,
       avatar_url=COALESCE(avatar_url,?) WHERE id=?`)
      .run(info.id, info.username, info.inServer == null ? null : +info.inServer, JSON.stringify(info.roles || []), now(), info.avatarUrl, uid);
  } else {
    q(`UPDATE users SET x_id=?, x_username=?, x_follows=?, x_checked_at=?, avatar_url=COALESCE(avatar_url,?) WHERE id=?`)
      .run(info.id, info.username, info.follows == null ? null : +info.follows, now(), info.avatarUrl, uid);
  }
}

function addPoints(uid, n, text) {
  const u = getUser(uid), d = today();
  let streak = u.streak;
  if (u.last_day !== d) streak = u.last_day === localDay(now() - 864e5) ? streak + 1 : 1;
  q("UPDATE users SET points=points+?, streak=?, last_day=? WHERE id=?").run(n, streak, d, uid);
  q("INSERT INTO devotion_log(user_id,ts,text,points) VALUES(?,?,?,?)").run(uid, now(), text, n);
}

/* ---------- penalty decrees: a missed deadline costs devotion points */
function applyPenalty(p, why) {
  q("UPDATE pledges SET status='failed', closed_at=? WHERE id=? AND status='active'").run(now(), p.id);
  if (p.pen_points > 0) {
    q("UPDATE users SET points=MAX(MIN(points,0), points-?) WHERE id=?").run(p.pen_points, p.user_id);
    q("INSERT INTO devotion_log(user_id,ts,text,points) VALUES(?,?,?,?)")
      .run(p.user_id, now(), `⚠️ Penalty (${p.pen_name || "missed decree"}, ${why}): ${p.task_text.slice(0, 50)}`, -p.pen_points);
  }
  // the punishment is a new free decree
  if (p.pen_text) q(`INSERT INTO pledges(user_id,kind,task_text,points,deadline,created_at) VALUES(?, 'punishment', ?, 0, ?, ?)`)
    .run(p.user_id, p.pen_text, now() + (+CONFIG.penalties.hours || 24) * 3600e3, now());
}
// settle deadlines: for one fan (when they open the site) or everyone (hourly)
function settlePledges(uid) {
  const rows = uid
    ? q("SELECT * FROM pledges WHERE user_id=? AND status='active' AND deadline<=?").all(uid, now())
    : q("SELECT * FROM pledges WHERE status='active' AND deadline<=?").all(now());
  for (const p of rows) {
    if (p.kind === "punishment") q("UPDATE pledges SET status='failed', closed_at=? WHERE id=?").run(now(), p.id);   // no extra penalty
    else applyPenalty(p, "time ran out");
  }
}
const pledgeJson = p => ({ id: p.id, kind: p.kind, task: p.task_text, points: p.points, write: !!p.verify,
  penalty: p.kind === "punishment" ? null : { name: p.pen_name, points: p.pen_points, punishment: p.pen_text },
  deadline: p.deadline, status: p.status, createdAt: p.created_at, closedAt: p.closed_at });

const money = v => Math.round(Number(v) * 100) / 100;
const validAmount = v => Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= 100000;

function budgetJson(uid) {
  q("INSERT INTO budgets(user_id) VALUES(?) ON CONFLICT DO NOTHING").run(uid);
  let b = q("SELECT * FROM budgets WHERE user_id=?").get(uid);
  if (b.pending_at && now() >= b.pending_at) {
    q("UPDATE budgets SET monthly=pending_amount, pending_amount=NULL, pending_at=NULL WHERE user_id=?").run(uid);
    b = q("SELECT * FROM budgets WHERE user_id=?").get(uid);
  }
  const entries = q("SELECT id,ts,month,amount,note FROM tributes WHERE user_id=? ORDER BY ts DESC").all(uid);
  const spent = money(entries.filter(e => e.month === thisMonth()).reduce((s, e) => s + e.amount, 0));
  return {
    monthly: b.monthly, spent,
    left: b.monthly == null ? null : money(Math.max(0, b.monthly - spent)),
    pending: b.pending_amount != null ? { amount: b.pending_amount, at: b.pending_at } : null,
    pauseUntil: b.pause_until && b.pause_until > now() ? b.pause_until : null,
    lifetime: money(entries.reduce((s, e) => s + e.amount, 0)),
    entries
  };
}

/* ------------------------------------------------------- app */
const app = express();
app.disable("x-powered-by");
// Behind a host's proxy (Render, Railway, Fly, nginx…) the real visitor IP is in X-Forwarded-For.
// Only trust it when there IS a proxy, otherwise anyone could fake their IP and dodge the login limit.
const TRUST_PROXY = (process.env.TRUST_PROXY || "").trim() || (SECURE ? "1" : "false");
app.set("trust proxy", TRUST_PROXY === "false" ? false : TRUST_PROXY === "true" ? true : isNaN(+TRUST_PROXY) ? TRUST_PROXY : +TRUST_PROXY);

const CSP = [
  "default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:", "media-src 'self' blob: https:", "connect-src 'self'"
].join("; ");
app.use((req, res, next) => {
  res.set({
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex, nofollow",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  });
  if (SECURE) res.set("Strict-Transport-Security", "max-age=15552000");
  next();
});

// For the host's health checks
app.get("/healthz", (req, res) => { q("SELECT 1").get(); res.type("text").send("ok"); });
/* ---------- Throne webhook (before express.json: the signature covers the RAW body) */
function throneKey() {
  let k = (process.env.THRONE_PUBLIC_KEY || "").trim().replace(/\\n/g, "\n");
  if (!k) return null;
  if (!k.includes("BEGIN")) k = `-----BEGIN PUBLIC KEY-----\n${k.replace(/\s+/g, "")}\n-----END PUBLIC KEY-----`;
  try { return crypto.createPublicKey(k); } catch { return null; }
}

app.post("/webhooks/throne", express.raw({ type: "*/*", limit: "256kb" }), (req, res) => {
  const key = throneKey();
  if (!key) { console.warn("[throne] webhook received but THRONE_PUBLIC_KEY is missing or invalid"); return res.status(503).json({ error: "not configured" }); }
  const ts = req.get("X-Signature-Timestamp") || "", sig = req.get("X-Signature-Ed25519") || "";
  if (!/^\d+$/.test(ts) || !/^[0-9a-fA-F]{128}$/.test(sig)) return res.status(401).json({ error: "bad signature" });
  if (Math.abs(now() / 1000 - Number(ts)) > 300) return res.status(401).json({ error: "stale timestamp" });   // replay protection
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  let valid = false;
  try { valid = crypto.verify(null, Buffer.concat([Buffer.from(ts + "."), body]), key, Buffer.from(sig, "hex")); } catch {}
  if (!valid) return res.status(401).json({ error: "bad signature" });

  let ev; try { ev = JSON.parse(body.toString("utf8")); } catch { return res.status(400).json({ error: "bad json" }); }
  const d = ev?.data;
  if (!ev?.event_id || !ev.event_type || !d) return res.status(400).json({ error: "bad event" });
  const amount = Number.isInteger(d.price) ? d.price : Number.isInteger(d.amount) ? d.amount : null;
  const thumb = /^https:\/\//.test(d.item_thumbnail_url || "") ? d.item_thumbnail_url : null;
  q(`INSERT OR IGNORE INTO throne_gifts(event_id,event_type,gifter,message,item_name,item_thumb,amount_minor,currency,is_surprise,received_at)
     VALUES(?,?,?,?,?,?,?,?,?,?)`).run(String(ev.event_id).slice(0, 80), String(ev.event_type).slice(0, 40),
    d.gifter_username ? String(d.gifter_username).slice(0, 80) : null, d.message ? String(d.message).slice(0, 1000) : null,
    d.item_name ? String(d.item_name).slice(0, 200) : null, thumb, amount, d.currency ? String(d.currency).slice(0, 8).toUpperCase() : null,
    d.is_surprise_gift ? 1 : 0, now());
  res.json({ ok: true });
});

app.use(express.json({ limit: "1mb" }));

// Load the logged-in user from the session cookie
app.use((req, res, next) => {
  const t = getCookie(req, COOKIE);
  if (t) {
    const u = q("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?").get(sha(t), now());
    if (u) {
      req.user = u; req.tokenHash = sha(t);
      if (!u.last_seen || now() - u.last_seen > 60e3) q("UPDATE users SET last_seen=? WHERE id=?").run(now(), u.id);   // at most once a minute
    }
  }
  next();
});

// Basic CSRF protection: every state-changing API call must carry a custom header
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.get("X-Palace") !== "1") return res.status(403).json({ error: "Bad request" });
  next();
});

const requireUser = (req, res, next) => req.user ? next() : res.status(401).json({ error: "Please log in" });
const requireAdmin = (req, res, next) => req.user?.role === "admin" ? next() : res.status(403).json({ error: "Admins only" });
const fail = (res, msg, code = 400) => res.status(code).json({ error: msg });

mountRoyalMail(app,db,requireUser,requireAdmin);
/* ---------- public config */
app.get("/api/config", (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.json({
    ...CONFIG,
    // Locked media: fans below the required points get no file path
    media: CONFIG.media.map(m => canSee(req.user, m) ? m : { type: m.type, src: null, locked: true, minPoints: m.minPoints }),
    auth: {
      discord: oauth.enabled("discord"), x: oauth.enabled("x"), xFollowCheck: process.env.X_CHECK_FOLLOW === "true",
      xEngagement: CONFIG.xVerify === "honor" || xe.enabled()
    },
    discordInvite: process.env.DISCORD_INVITE || ""
  });
});

/* ---------- username/password accounts */
const USER_RE = /^[a-zA-Z0-9_.]{3,24}$/;

app.post("/api/auth/signup", (req, res) => {
  const { username, password, displayName, consent } = req.body || {};
  if (tooMany("signup:" + req.ip, 5, 60 * 60e3)) return fail(res, "Too many new accounts from here. Try again later.", 429);
  if (consent !== true) return fail(res, "Please confirm all the points first");
  if (!USER_RE.test(username || "")) return fail(res, "Username: 3–24 letters, numbers, _ or .");
  if (typeof password !== "string" || password.length < 8 || password.length > 200) return fail(res, "Password: 8 to 200 characters");
  const name = String(displayName || username).trim().slice(0, 40);
  if (q("SELECT 1 FROM users WHERE username=?").get(username)) return fail(res, "That username is taken");
  const r = q("INSERT INTO users(role,username,password_hash,display_name,consent_at,created_at) VALUES('fan',?,?,?,?,?)")
    .run(username, hashPw(password), name, now(), now());
  startSession(res, Number(r.lastInsertRowid));
  res.json({ ok: true });
});

app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body || {};
  const uKey = "login-user:" + String(username || "").toLowerCase();
  // per visitor (any username) and per username (from anywhere): stops password guessing
  if (tooMany("login-ip:" + req.ip, 20) || overLimit(uKey, 10)) return fail(res, "Too many attempts. Try again in 15 minutes.", 429);
  const u = q("SELECT * FROM users WHERE username=?").get(String(username || ""));
  if (!checkPw(String(password || "").slice(0, 200), u?.password_hash) || !u) { tooMany(uKey, 10); return fail(res, "Wrong username or password", 401); }
  clearHits(uKey);
  startSession(res, u.id);
  res.json({ ok: true, role: u.role });
});

app.post("/api/auth/logout", (req, res) => {
  const t = getCookie(req, COOKIE);
  if (t) q("DELETE FROM sessions WHERE token_hash=?").run(sha(t));
  res.clearCookie(COOKIE, cookieOpts);
  res.json({ ok: true });
});

/* ---------- Discord / X login */
app.get("/auth/:provider/start", (req, res) => {
  const p = req.params.provider;
  const back = msg => res.redirect("/?error=" + encodeURIComponent(msg));
  if (!oauth.enabled(p)) return back("That login isn't set up yet");
  const mode = ["signup", "login", "link"].includes(req.query.mode) ? req.query.mode : "login";
  if (mode === "link" && !req.user) return back("Please log in first");
  if (mode === "signup" && req.query.consent !== "1") return back("Please confirm all the points first");
  q("DELETE FROM oauth_states WHERE created<?").run(now() - 10 * 60e3);
  const state = crypto.randomBytes(24).toString("base64url");
  const verifier = crypto.randomBytes(48).toString("base64url");
  q("INSERT INTO oauth_states VALUES(?,?,?,?,?,?)").run(state, p, verifier, mode, req.user?.id ?? null, now());
  res.redirect(oauth.authUrl(p, state, verifier, `${BASE_URL}/auth/${p}/callback`));
});

app.get("/auth/:provider/callback", async (req, res) => {
  const p = req.params.provider, name = oauth.NAMES[p] || p;
  const back = msg => res.redirect("/?error=" + encodeURIComponent(msg));
  const st = q("SELECT * FROM oauth_states WHERE state=? AND provider=?").get(String(req.query.state || ""), p);
  q("DELETE FROM oauth_states WHERE state=?").run(String(req.query.state || ""));
  if (!st || now() - st.created > 10 * 60e3) return back("That login link expired. Please try again.");
  if (req.query.error || !req.query.code) return back(`${name} login was cancelled`);

  let info;
  try { info = await oauth.exchange(p, String(req.query.code), st.verifier, `${BASE_URL}/auth/${p}/callback`); }
  catch (e) { console.error(`[${p}]`, e.message); return back(`Couldn't connect to ${name}. Please try again.`); }

  const col = p === "discord" ? "discord_id" : "x_id";
  const existing = q(`SELECT * FROM users WHERE ${col}=?`).get(info.id);

  if (st.mode === "link") {
    const u = getUser(st.user_id);
    if (!u) return back("Please log in again");
    if (existing && existing.id !== u.id) return back(`That ${name} account is already linked to another profile`);
    saveProvider(u.id, p, info);
    return res.redirect(`/?linked=${p}#profile`);
  }
  if (existing) { saveProvider(existing.id, p, info); startSession(res, existing.id); return res.redirect("/"); }
  if (st.mode !== "signup") return back(`No profile uses this ${name} account yet. Choose "Join the court" to create one.`);

  const r = q("INSERT INTO users(role,display_name,avatar_url,consent_at,created_at) VALUES('fan',?,?,?,?)")
    .run(String(info.displayName || info.username).slice(0, 40), info.avatarUrl, now(), now());
  const uid = Number(r.lastInsertRowid);
  saveProvider(uid, p, info);
  startSession(res, uid);
  res.redirect("/?welcome=1#profile");
});

/* ---------- my profile */
app.get("/api/me", requireUser, (req, res) => {
  const perks = grantPerks(req.user.id);
  res.json({ ...meJson(getUser(req.user.id)), perks });
});

app.patch("/api/me", requireUser, (req, res) => {
  const { displayName, bio, fanslyUsername, throneUsername, xName, discordName, penaltyOpt } = req.body || {};
  const u = req.user;
  // Tasks tab: penalty decrees on/off. Switching OFF releases every accepted decree without penalty (the fan can always stop).
  // X: accepts "name", "@name" or a profile link
  let xn = u.x_name;
  if (xName != null) {
    xn = String(xName).trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@/, "") || null;
    if (xn && !/^[A-Za-z0-9_]{1,15}$/.test(xn)) return fail(res, "That doesn't look like an X username (letters, numbers and _ only, 15 max)");
    if (xn && q("SELECT 1 FROM users WHERE x_name=? COLLATE NOCASE AND id<>?").get(xn, u.id))
      return fail(res, "That X username is already on another profile. If it's yours, contact the Princess.");
  }
  // Discord: new usernames (lowercase letters, numbers, _ and .) or old "name#1234"
  let dn = u.discord_name;
  if (discordName != null) {
    dn = String(discordName).trim().replace(/^@/, "") || null;
    if (dn && !/^[a-z0-9_.]{2,32}$/.test(dn.toLowerCase()) && !/^.{2,32}#\d{4}$/.test(dn)) return fail(res, "That doesn't look like a Discord username");
    if (dn && /^[A-Za-z0-9_.]+$/.test(dn)) dn = dn.toLowerCase();
    if (dn && q("SELECT 1 FROM users WHERE discord_name=? COLLATE NOCASE AND id<>?").get(dn, u.id))
      return fail(res, "That Discord username is already on another profile. If it's yours, contact the Princess.");
  }
  let throne = u.throne_username;
  if (throneUsername != null) {
    throne = String(throneUsername).trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?throne\.com\//i, "").replace(/\/.*$/, "").slice(0, 40) || null;
    if (throne && !/^[a-zA-Z0-9_.-]+$/.test(throne)) return fail(res, "That doesn't look like a Throne name");
    if (throne && throne.toLowerCase() === "anonymous") return fail(res, "Use the name you send gifts with, not Anonymous");
    if (throne && q("SELECT 1 FROM users WHERE throne_username=? COLLATE NOCASE AND id<>?").get(throne, u.id))
      return fail(res, "That Throne name is already on another profile. If it's yours, contact the Princess.");
  }
  const name = displayName != null ? String(displayName).trim().slice(0, 40) : u.display_name;
  if (!name) return fail(res, "Your name can't be empty");
  let fansly = fanslyUsername != null ? String(fanslyUsername).trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?fansly\.com\//i, "").slice(0, 40) : u.fansly_username;
  if (fansly && !/^[a-zA-Z0-9_.-]+$/.test(fansly)) return fail(res, "That doesn't look like a Fansly username");
  fansly = fansly || null;
  const changedFansly = fansly !== u.fansly_username;
  q(`UPDATE users SET display_name=?, bio=?, fansly_username=?, throne_username=?, x_name=?, discord_name=?,
     fansly_tier=CASE WHEN ? THEN NULL ELSE fansly_tier END WHERE id=?`)
    .run(name, bio != null ? String(bio).slice(0, 300) : u.bio, fansly, throne, xn, dn, changedFansly ? 1 : 0, u.id);
  if (typeof penaltyOpt === "boolean") transaction(() => {
    q("UPDATE users SET penalty_opt=? WHERE id=?").run(+penaltyOpt,u.id);
    if (!penaltyOpt) q("UPDATE pledges SET status='cancelled', closed_at=? WHERE user_id=? AND status='active'").run(now(),u.id);
  });
  res.json(meJson(getUser(u.id)));
});

app.post("/api/me/unlink/:provider", requireUser, (req, res) => {
  const p = req.params.provider, u = req.user;
  if (!["discord", "x"].includes(p)) return fail(res, "Unknown provider");
  const others = [!!u.password_hash, p !== "discord" && !!u.discord_id, p !== "x" && !!u.x_id].some(Boolean);
  if (!others) return fail(res, "This is your only way to log in. Link another account first.");
  if (p === "discord") q("UPDATE users SET discord_id=NULL,discord_username=NULL,discord_in_server=NULL,discord_roles=NULL,discord_checked_at=NULL WHERE id=?").run(u.id);
  else q("UPDATE users SET x_id=NULL,x_username=NULL,x_follows=NULL,x_checked_at=NULL WHERE id=?").run(u.id);
  res.json(meJson(getUser(u.id)));
});

app.post("/api/me/password", requireUser, (req, res) => {
  const { username, password, current } = req.body || {};
  const u = req.user;
  if (u.password_hash && tooMany("pw:" + u.id, 10)) return fail(res, "Too many attempts. Try again in 15 minutes.", 429);
  if (u.password_hash && !checkPw(String(current || "").slice(0, 200), u.password_hash)) return fail(res, "Current password is wrong", 401);
  if (typeof password !== "string" || password.length < 8 || password.length > 200) return fail(res, "Password: 8 to 200 characters");
  if (u.role === "admin" && password.length < 12) return fail(res, "Your admin password needs 12+ characters");
  let uname = u.username;
  if (!uname) {
    if (!USER_RE.test(username || "")) return fail(res, "Username: 3–24 letters, numbers, _ or .");
    if (q("SELECT 1 FROM users WHERE username=?").get(username)) return fail(res, "That username is taken");
    uname = username;
  }
  q("UPDATE users SET username=?, password_hash=? WHERE id=?").run(uname, hashPw(password), u.id);
  // a new password logs out every other device (e.g. if someone else knew the old one)
  q("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").run(u.id, req.tokenHash || "");
  res.json(meJson(getUser(u.id)));
});

app.delete("/api/me", requireUser, (req, res) => {
  if (req.user.role === "admin") return fail(res, "The admin account can't be deleted here");
  if (req.body?.confirm !== "DELETE") return fail(res, "Type DELETE to confirm");
  q("DELETE FROM users WHERE id=?").run(req.user.id);   // cascades to sessions, log, budget, tributes
  res.clearCookie(COOKIE, cookieOpts);
  res.json({ ok: true });
});

/* ---------- devotion: tasks & sessions */
app.post("/api/tasks/complete", requireUser, (req, res) => {
  const i = Number(req.body?.index), t = CONFIG.tasks[i];
  if (!t) return fail(res, "Unknown task");
  if (t.penalty) return fail(res, "Accept this decree first: it has a deadline");
  if (t.verify) return fail(res, "This decree must be sent to the Princess for approval");
  const cd = (+CONFIG.points.taskCooldownSec || 0) * 1000;
  if (req.user.last_task_at && now() - req.user.last_task_at < cd) return fail(res, "Take your time and really do the task first 💗", 429);
  q("UPDATE users SET tasks_done=tasks_done+1, last_task_at=? WHERE id=?").run(now(), req.user.id);
  addPoints(req.user.id, t.points, t.text);
  res.json(meJson(getUser(req.user.id)));
});

/* ---------- decrees that need the Princess's approval (writing): points only when she accepts */
const MAX_PENDING = 10;
const subJson = s => ({ id: s.id, task: s.task_text, points: s.points, body: s.body, status: s.status, note: s.note, awarded: s.awarded, createdAt: s.created_at, reviewedAt: s.reviewed_at });

// returns an error message, or null when the writing was sent
function submitWriting(user, taskText, points, rawBody, checkCooldown = true) {
  const body = String(rawBody || "").replace(/\r\n/g, "\n").trim();
  if (body.length < 10) return "Write a little more for the Princess (10 characters at least)";
  if (body.length > 3000) return "That's too long (3000 characters max)";
  const cd = (+CONFIG.points.taskCooldownSec || 0) * 1000;
  if (checkCooldown && user.last_task_at && now() - user.last_task_at < cd) return "Take your time and really do the task first 💗";
  const pending = q("SELECT COUNT(*) AS n FROM submissions WHERE user_id=? AND status='pending'").get(user.id).n;
  if (pending >= MAX_PENDING) return `You already have ${pending} decrees waiting for the Princess. Wait until she reads them 💗`;
  q("UPDATE users SET last_task_at=? WHERE id=?").run(now(), user.id);
  q("INSERT INTO submissions(user_id,task_text,points,body,created_at) VALUES(?,?,?,?,?)").run(user.id, taskText, points, body, now());
  return null;
}

app.post("/api/tasks/submit", requireUser, (req, res) => {
  const t = CONFIG.tasks[Number(req.body?.index)];
  if (!t || !t.verify) return fail(res, "Unknown decree");
  if (t.penalty) return fail(res, "Accept this decree first: it has a deadline");
  const err = submitWriting(req.user, t.text, t.points, req.body?.body);
  if (err) return fail(res, err, /Take your time/.test(err) ? 429 : 400);
  res.json({ ok: true });
});

/* ---------- penalty decrees (only for fans who allowed them in Limits) */
const penaltyOf = t => (CONFIG.penalties.list || []).find(p => p.name === t.penalty);

app.post("/api/pledges", requireUser, (req, res) => {
  const i = Number(req.body?.index), t = CONFIG.tasks[i];
  if (!t || !t.penalty) return fail(res, "Unknown decree");
  const pen = penaltyOf(t);
  if (!pen) return fail(res, "This decree's penalty no longer exists");
  if (!req.user.penalty_opt) return fail(res, "Tick “I accept penalty decrees” in your Tasks tab first");
  settlePledges(req.user.id);
  const active = q("SELECT task_text FROM pledges WHERE user_id=? AND status='active' AND kind='decree'").all(req.user.id);
  const max = Math.max(1, +CONFIG.penalties.maxActive || 3);
  if (active.length >= max) return fail(res, `You already carry ${active.length} accepted decrees. Finish one first 💗`);
  if (active.some(a => a.task_text === t.text)) return fail(res, "You already accepted this decree");
  const hours = Math.max(1, +CONFIG.penalties.hours || 24);
  q(`INSERT INTO pledges(user_id,kind,task_text,points,verify,pen_name,pen_points,pen_text,deadline,created_at)
     VALUES(?, 'decree', ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(req.user.id, t.text, t.points, t.verify ? 1 : 0, pen.name, Math.max(0, +pen.points || 0), pen.punishment || null, now() + hours * 3600e3, now());
  res.json(meJson(getUser(req.user.id)));
});

app.post("/api/pledges/:id/done", requireUser, (req, res) => {
  settlePledges(req.user.id);
  const p = q("SELECT * FROM pledges WHERE id=? AND user_id=?").get(Number(req.params.id), req.user.id);
  if (!p) return fail(res, "Unknown decree", 404);
  if (p.status !== "active") return fail(res, p.status === "failed" ? "Too late: the deadline has passed" : "Already closed");
  if (p.verify) {
    const err = submitWriting(req.user, p.task_text, p.points, req.body?.body, false);
    if (err) return fail(res, err);
    q("UPDATE pledges SET status='done', closed_at=? WHERE id=?").run(now(), p.id);   // sent in time: no penalty; points when she accepts
  } else {
    const cd = (+CONFIG.points.taskCooldownSec || 0) * 1000;
    if (now() - p.created_at < cd) return fail(res, "Take your time and really do the task first 💗", 429);
    q("UPDATE pledges SET status='done', closed_at=? WHERE id=?").run(now(), p.id);
    q("UPDATE users SET tasks_done=tasks_done+1, last_task_at=? WHERE id=?").run(now(), req.user.id);
    if (p.points > 0) addPoints(req.user.id, p.points, p.kind === "punishment" ? `Punishment done: ${p.task_text.slice(0, 50)}` : p.task_text);
    else q("INSERT INTO devotion_log(user_id,ts,text,points) VALUES(?,?,?,0)").run(req.user.id, now(), `Punishment done: ${p.task_text.slice(0, 60)}`);
  }
  res.json(meJson(getUser(req.user.id)));
});

// "I failed": take the penalty now
app.post("/api/pledges/:id/fail", requireUser, (req, res) => {
  const p = q("SELECT * FROM pledges WHERE id=? AND user_id=? AND status='active'").get(Number(req.params.id), req.user.id);
  if (!p) return fail(res, "Unknown decree", 404);
  if (p.kind === "punishment") q("UPDATE pledges SET status='failed', closed_at=? WHERE id=?").run(now(), p.id);
  else applyPenalty(p, "admitted");
  res.json(meJson(getUser(req.user.id)));
});

app.get("/api/submissions", requireUser, (req, res) => {
  res.json(q("SELECT * FROM submissions WHERE user_id=? ORDER BY created_at DESC LIMIT 30").all(req.user.id).map(subJson));
});

app.delete("/api/submissions/:id", requireUser, (req, res) => {
  const r = q("DELETE FROM submissions WHERE id=? AND user_id=? AND status='pending'").run(Number(req.params.id), req.user.id);
  if (!r.changes) return fail(res, "Only a decree that is still waiting can be taken back");
  res.json({ ok: true });
});

app.post("/api/fx/start", requireUser, (req, res) => {
  q("UPDATE users SET fx_started_at=?, fx_mode='melt' WHERE id=?").run(now(), req.user.id);
  res.json({ ok: true });
});

app.post("/api/fx/finish", requireUser, (req, res) => {
  const u = req.user;
  let gained = 0;
  if (u.fx_started_at) {
    const cap = Math.max(1, +CONFIG.points.sessionMaxMinutes || 25);
    const mins = Math.floor(Math.min(now() - u.fx_started_at, cap * 60e3) / 60e3);
    if (mins > 0) {
      gained = mins * (+CONFIG.points.sessionPerMinute || 0);
      q("UPDATE users SET melt_min=melt_min+? WHERE id=?").run(mins, u.id);
      if (gained > 0) addPoints(u.id, gained, `Melted for ${mins} min`);
    }
  }
  q("UPDATE users SET fx_started_at=NULL, fx_mode=NULL WHERE id=?").run(u.id);
  res.json({ gained, me: meJson(getUser(u.id)) });
});

/* ---------- coin drop: the server picks the slot (weighted), the page only animates it */
app.post("/api/coin/drop", requireUser, (req, res) => {
  const cd = CONFIG.coinDrop;
  if (!cd.enabled) return fail(res, "The coin drop is closed right now");
  const u = getUser(req.user.id);
  if (coinsLeft(u).left <= 0) return fail(res, "No earned coins left");
  const total = cd.slots.reduce((s, x) => s + Math.max(0, +x.weight || 0), 0);
  if (!(total > 0) || !Number.isFinite(total)) return fail(res, "Coin prizes are not configured correctly");
  let roll = (crypto.randomInt(0, 2 ** 32) / 2 ** 32) * total, slot = 0;
  for (; slot < cd.slots.length - 1; slot++) { roll -= Math.max(0, +cd.slots[slot].weight || 0); if (roll < 0) break; }
  const prize = cd.slots[slot];
  const pts = Math.max(0, +prize.points || 0);
  transaction(() => {
    q("UPDATE users SET coin_spent_total=coin_spent_total+1 WHERE id=?").run(u.id);
    if (pts > 0) addPoints(u.id, pts, `Coin drop · ${prize.label}`);
  });
  res.json({ slot, label: prize.label, points: pts, me: meJson(getUser(u.id)) });
});

/* ---------- points for liking / reposting the Princess's X posts */
app.post("/api/x/claim", requireUser, async (req, res) => {
  const id = String(req.body?.tweetId || "");
  if (!(CONFIG.proclamations || []).some(p => p.id === id)) return fail(res, "Unknown post");
  const u = req.user;
  if (!u.x_id && !u.x_name) return fail(res, "Add your X username in your Profile first");
  const claimed = new Set(q("SELECT action FROM x_claims WHERE user_id=? AND tweet_id=?").all(u.id, id).map(r => r.action));
  const want = ["like", "repost"].filter(a => !claimed.has(a));
  if (!want.length) return fail(res, "Already claimed 💗");

  let done = [];
  if (CONFIG.xVerify === "honor") done = want;
  else {
    if (!xe.enabled()) return fail(res, "Automatic checking isn't set up yet");
    try {
      const e = await xe.engagement(id);
      const set = a => a === "like" ? e.likers : e.reposters;
      // the connected X account wins; otherwise the username typed in the profile
      done = want.filter(a => u.x_id ? set(a).has(u.x_id) : set(a).has("@" + u.x_name.toLowerCase()));
    } catch (err) { console.warn("[x] engagement check failed:", err.message); return fail(res, "Couldn't check X right now. Try again in a few minutes.", 502); }
  }
  let gained = 0;
  transaction(() => { for (const a of done) {
    if (!q("INSERT OR IGNORE INTO x_claims VALUES(?,?,?,?)").run(u.id, id, a, now()).changes) continue;
    const n = +(a === "like" ? CONFIG.points.xLike : CONFIG.points.xRepost) || 0;
    if (n > 0) { addPoints(u.id, n, a === "like" ? "Liked a royal proclamation" : "Reposted a royal proclamation"); gained += n; }
  }
  });
  res.json({ done, missing: want.filter(a => !done.includes(a)), gained, me: meJson(getUser(u.id)) });
});

/* ---------- private budget & tributes (never exposed to admin) */
app.get("/api/budget", requireUser, (req, res) => res.json(budgetJson(req.user.id)));

app.post("/api/budget/set", requireUser, (req, res) => {
  const v = Number(req.body?.amount);
  if (!Number.isFinite(v) || v < 0 || v > 100000) return fail(res, "Enter a valid amount");
  const b = budgetJson(req.user.id);
  if (b.monthly == null || v <= b.monthly)
    q("UPDATE budgets SET monthly=?, pending_amount=NULL, pending_at=NULL WHERE user_id=?").run(money(v), req.user.id);
  else
    q("UPDATE budgets SET pending_amount=?, pending_at=? WHERE user_id=?").run(money(v), now() + 864e5, req.user.id);
  res.json(budgetJson(req.user.id));
});

app.post("/api/budget/cancel-pending", requireUser, (req, res) => {
  q("UPDATE budgets SET pending_amount=NULL, pending_at=NULL WHERE user_id=?").run(req.user.id);
  res.json(budgetJson(req.user.id));
});

app.post("/api/budget/pause", requireUser, (req, res) => {
  const d = Number(req.body?.days);
  if (![7, 30, 90].includes(d)) return fail(res, "Choose 7, 30 or 90 days");
  const b = budgetJson(req.user.id);
  q("UPDATE budgets SET pause_until=? WHERE user_id=?").run(Math.max(b.pauseUntil || 0, now() + d * 864e5), req.user.id);
  res.json(budgetJson(req.user.id));
});

app.post("/api/tribute", requireUser, (req, res) => {
  const { note, via } = req.body || {};
  let { amount } = req.body || {};
  let label = String(note || "Other").slice(0, 60), url = null;
  if (via === "throne") {
    const fromMelt = req.body?.source === "melt";
    if (req.body?.item === "custom" && !fromMelt) {
      // any amount: opens the Princess's Throne page
      if (!/^https:\/\//.test(CONFIG.throneUrl || "")) return fail(res, "The Princess hasn't added her Throne page yet");
      label = "Throne"; url = CONFIG.throneUrl;
    } else {
      // a Throne item: amount + link come from the admin's list, never from the browser
      const item = (CONFIG.throne.items || [])[Number(req.body?.item)];
      if (!item) return fail(res, "Unknown Throne item");
      amount = item.amount; label = `Throne · ${item.label}${fromMelt ? " (Melt)" : ""}`; url = item.url;
    }
  }
  if (!validAmount(amount) || money(amount) <= 0) return fail(res, "Enter a valid amount");
  const v = money(amount), b = budgetJson(req.user.id);
  if (via === "throne") {
    if (b.pauseUntil) return fail(res, "Tributes are paused");
    if (b.monthly == null) return fail(res, "Set a monthly budget first");
    if (v > b.left) return fail(res, `That's over your budget. You have ${CONFIG.currency}${b.left} left this month.`);
  }
  transaction(() => {
    const before = Math.floor(tributeTotal(req.user.id));
    q("INSERT INTO tributes(user_id,ts,month,amount,note) VALUES(?,?,?,?,?)").run(req.user.id, now(), thisMonth(), v, label);
    const delta = Math.floor(tributeTotal(req.user.id)) - before;
    if (delta) addPoints(req.user.id, delta, "Tribute logged");
  });
  res.json({ ...budgetJson(req.user.id), url, me: meJson(getUser(req.user.id)) });
});

app.delete("/api/tribute/:id", requireUser, (req, res) => {
  transaction(() => {
    const before = Math.floor(tributeTotal(req.user.id));
    q("DELETE FROM tributes WHERE id=? AND user_id=?").run(Number(req.params.id), req.user.id);
    const delta = before - Math.floor(tributeTotal(req.user.id));
    if (delta) {
      // Allow a negative accounting balance internally so deleting and re-adding cannot manufacture points.
      q("UPDATE users SET points=points-? WHERE id=?").run(delta,req.user.id);
      q("INSERT INTO devotion_log(user_id,ts,text,points) VALUES(?,?,?,?)").run(req.user.id,now(),"Tribute removed",-delta);
    }
  });
  res.json({ ...budgetJson(req.user.id), me: meJson(getUser(req.user.id)) });
});

/* ---------- admin */
/* Throne gifts, matched to fans by the "Your name on Throne" profile field */
const giftTotalsFor = name => !name ? [] :
  q("SELECT currency, SUM(amount_minor) AS total, COUNT(*) AS n FROM throne_gifts WHERE gifter=? COLLATE NOCASE GROUP BY currency").all(name);

app.get("/api/admin/throne", requireUser, requireAdmin, (req, res) => {
  const fans = q("SELECT id, display_name, avatar_url, throne_username FROM users WHERE throne_username IS NOT NULL").all();
  const byName = new Map(fans.map(f => [f.throne_username.toLowerCase(), { id: f.id, displayName: f.display_name, avatarUrl: f.avatar_url }]));
  const gifts = q("SELECT * FROM throne_gifts ORDER BY received_at DESC LIMIT 1000").all().map(g => ({
    id: g.event_id, type: g.event_type, gifter: g.gifter, message: g.message, item: g.item_name, thumb: g.item_thumb,
    amount: g.amount_minor, currency: g.currency, surprise: !!g.is_surprise, at: g.received_at,
    fan: g.gifter ? byName.get(g.gifter.toLowerCase()) || null : null
  }));
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const totals = q(`SELECT currency, SUM(amount_minor) AS total, COUNT(*) AS n,
      SUM(CASE WHEN received_at>=? THEN amount_minor ELSE 0 END) AS month, SUM(CASE WHEN received_at>=? THEN 1 ELSE 0 END) AS monthN
      FROM throne_gifts GROUP BY currency`).all(monthStart, monthStart);
  const top = q(`SELECT gifter, currency, SUM(amount_minor) AS total, COUNT(*) AS n FROM throne_gifts
      WHERE gifter IS NOT NULL AND gifter<>'Anonymous' GROUP BY gifter COLLATE NOCASE, currency ORDER BY total DESC LIMIT 10`).all()
    .map(t => ({ ...t, fan: byName.get(t.gifter.toLowerCase()) || null }));
  const last = q("SELECT MAX(received_at) AS t FROM throne_gifts").get().t;
  res.json({ configured: !!throneKey(), webhookUrl: `${BASE_URL}/webhooks/throne`, https: SECURE, lastReceived: last, totals, top, gifts });
});

app.get("/api/admin/followers", requireUser, requireAdmin, (req, res) => {
  const rows = q("SELECT * FROM users WHERE role='fan' ORDER BY created_at DESC").all();
  res.json(rows.map(u => ({
    throne: u.throne_username ? { username: u.throne_username, totals: giftTotalsFor(u.throne_username) } : null,
    xName: u.x_name, discordName: u.discord_name,
    penalties: {
      optIn: !!u.penalty_opt,
      active: q("SELECT COUNT(*) AS n FROM pledges WHERE user_id=? AND status='active'").get(u.id).n,
      failed: q("SELECT COUNT(*) AS n FROM pledges WHERE user_id=? AND status='failed' AND kind='decree'").get(u.id).n,
      done: q("SELECT COUNT(*) AS n FROM pledges WHERE user_id=? AND status='done' AND kind='decree'").get(u.id).n
    },
    id: u.id, username: u.username, displayName: u.display_name, avatarUrl: u.avatar_url, bio: u.bio,
    createdAt: u.created_at, lastSeen: u.last_seen,
    fansly: { username: u.fansly_username, tier: u.fansly_tier, setAt: u.fansly_tier_set_at },
    tier: tierOf(u),
    discord: u.discord_id ? { username: u.discord_username, inServer: bool(u.discord_in_server) } : null,
    x: u.x_id ? { username: u.x_username, follows: bool(u.x_follows), checkedAt: u.x_checked_at } : null,
    stats: { points: Math.max(0, u.points), tasksDone: u.tasks_done, meltMin: u.melt_min, streak: u.streak }
  })));
});

app.get("/api/admin/submissions", requireUser, requireAdmin, (req, res) => {
  const pending = req.query.status !== "reviewed";
  const rows = q(`SELECT s.*, u.display_name, u.username, u.avatar_url FROM submissions s JOIN users u ON u.id=s.user_id
      WHERE ${pending ? "s.status='pending' ORDER BY s.created_at ASC" : "s.status<>'pending' ORDER BY s.reviewed_at DESC"} LIMIT 200`).all();
  res.json({
    pendingCount: q("SELECT COUNT(*) AS n FROM submissions WHERE status='pending'").get().n,
    items: rows.map(s => ({ ...subJson(s), fan: { id: s.user_id, displayName: s.display_name, username: s.username, avatarUrl: s.avatar_url } }))
  });
});

app.post("/api/admin/submissions/:id", requireUser, requireAdmin, (req, res) => {
  const id = Number(req.params.id), { action } = req.body || {};
  if (!["accept", "reject"].includes(action)) return fail(res, "Choose accept or reject");
  const s = q("SELECT * FROM submissions WHERE id=?").get(id);
  if (!s) return fail(res, "Unknown submission", 404);
  const note = String(req.body?.note || "").trim().slice(0, 300) || null;
  let pts = 0;
  if (action === "accept") {
    pts = req.body?.points === undefined || req.body?.points === "" ? s.points : parseInt(req.body.points);
    if (!Number.isFinite(pts) || pts < 0 || pts > 100000) return fail(res, "Points must be 0 or more");
  }
  // the status check in the WHERE makes a double click harmless
  const r = q("UPDATE submissions SET status=?, note=?, awarded=?, reviewed_at=? WHERE id=? AND status='pending'")
    .run(action === "accept" ? "accepted" : "rejected", note, action === "accept" ? pts : null, now(), id);
  if (!r.changes) return fail(res, "Already reviewed");
  if (action === "accept") {
    q("UPDATE users SET tasks_done=tasks_done+1 WHERE id=?").run(s.user_id);
    addPoints(s.user_id, pts, `✍️ Accepted by the Princess: ${s.task_text.slice(0, 60)}`);
  }
  res.json({ ok: true });
});

app.patch("/api/admin/followers/:id", requireUser, requireAdmin, (req, res) => {
  const tier = req.body?.fanslyTier || null;
  if (tier && !(CONFIG.fanslyTiers || []).includes(tier)) return fail(res, "Unknown tier");
  q("UPDATE users SET fansly_tier=?, fansly_tier_set_at=? WHERE id=? AND role='fan'").run(tier, tier ? now() : null, Number(req.params.id));
  res.json({ ok: true });
});

app.post("/api/admin/followers/:id/points", requireUser, requireAdmin, (req, res) => {
  const n = parseInt(req.body?.delta), id = Number(req.params.id);
  if (!Number.isFinite(n) || !n || Math.abs(n) > 100000) return fail(res, "Enter a number of points, e.g. 50 or -20");
  if (!q("SELECT 1 FROM users WHERE id=? AND role='fan'").get(id)) return fail(res, "Unknown fan", 404);
  const reason = String(req.body?.reason || "").trim().slice(0, 80) || (n > 0 ? "A gift from the Princess" : "Adjusted by the Princess");
  q("UPDATE users SET points=CASE WHEN ? < 0 THEN MAX(MIN(points,0), points+?) ELSE points+? END WHERE id=?").run(n,n,n,id);
  q("INSERT INTO devotion_log(user_id,ts,text,points) VALUES(?,?,?,?)").run(id, now(), reason, n);
  res.json({ ok: true });
});

// A fan forgot their password: make a temporary one (shown once to the admin) and log them out everywhere
app.post("/api/admin/followers/:id/reset-password", requireUser, requireAdmin, (req, res) => {
  const u = q("SELECT * FROM users WHERE id=? AND role='fan'").get(Number(req.params.id));
  if (!u) return fail(res, "Unknown fan", 404);
  if (!u.username) return fail(res, "This fan has no username: they log in with Discord or X, so there's no password to reset");
  const temp = crypto.randomBytes(9).toString("base64url");
  q("UPDATE users SET password_hash=? WHERE id=?").run(hashPw(temp), u.id);
  q("DELETE FROM sessions WHERE user_id=?").run(u.id);
  res.json({ username: u.username, password: temp });
});

app.delete("/api/admin/followers/:id", requireUser, requireAdmin, (req, res) => {
  q("DELETE FROM users WHERE id=? AND role='fan'").run(Number(req.params.id));
  res.json({ ok: true });
});

app.put("/api/admin/config", requireUser, requireAdmin, (req, res) => {
  const c = req.body;
  const arrays = ["links", "media", "mantras", "tasks", "ranks", "fanslyTiers"];
  if (!c || typeof c.name !== "string" || arrays.some(k => !Array.isArray(c[k]))) return fail(res, "Invalid config");
  if ((c.proclamations || []).some(p => !/^\d{5,25}$/.test(p.id))) return fail(res, "A proclamation has an invalid post ID");
  // media: a file of this site ("images/x.png") or an https:// address; nothing else (no javascript:, no ../)
  if (c.media.some(m => typeof m.src !== "string" || !(/^https:\/\/\S+$/.test(m.src) || (/^[\w\-./]+$/.test(m.src) && !m.src.includes("..") && !m.src.startsWith("/")))))
    return fail(res, "Invalid media list");
  // links shown to fans must be real web links
  if (c.links.some(l => !/^https?:\/\/\S+$/.test(String(l?.url || "")))) return fail(res, "Each link must start with https://");
  const slots = c.coinDrop?.slots;
  if (slots && (slots.length !== 5 || slots.some(s => !s.label || !Number.isSafeInteger(+s.points) || +s.points < 0 || !Number.isFinite(+s.weight) || +s.weight < 0 || +s.weight > 1000000) || !slots.some(s => +s.weight > 0)))
    return fail(res, "The coin drop needs 5 slots, each with a name, points and a chance (at least one chance above 0)");
  if (c.throneUrl && !/^https:\/\//.test(c.throneUrl)) return fail(res, "Your Throne page link must start with https://");
  if ((c.throne?.items || []).some(i => !validAmount(i.amount) || !/^https:\/\//.test(i.url || "") || !i.label))
    return fail(res, "Each Throne item needs a name, an amount and an https:// link");
  // penalties: points only (0–1000), never money; a punishment is a free decree text
  const pen = c.penalties || {};
  c.penalties = {
    hours: Math.min(24 * 14, Math.max(1, parseInt(pen.hours) || 24)),
    maxActive: Math.min(10, Math.max(1, parseInt(pen.maxActive) || 3)),
    list: (Array.isArray(pen.list) ? pen.list : []).map(p => ({
      name: String(p?.name || "").trim().slice(0, 40), points: Math.min(1000, Math.max(0, parseInt(p?.points) || 0)),
      punishment: String(p?.punishment || "").trim().slice(0, 300)
    })).filter(p => p.name).slice(0, 30)
  };
  const penNames = new Set(c.penalties.list.map(p => p.name));
  const badPen = c.tasks.find(t => t.penalty && !penNames.has(t.penalty));
  if (badPen) return fail(res, `The decree "${String(badPen.text).slice(0, 40)}…" uses the penalty "${badPen.penalty}", which isn't in your penalty list`);
  c.tasks = c.tasks.map(t => {
    const o = { level: Math.min(5, Math.max(1, parseInt(t.level) || 1)), points: Math.max(0, parseInt(t.points) || 0), text: String(t.text || "") };
    if (t.verify) o.verify = "write";
    if (t.penalty) o.penalty = String(t.penalty);
    return o;
  }).filter(t => t.text);
  if (c.popups) {
    const strs = (a, n) => (Array.isArray(a) ? a : []).map(s => String(s).trim().slice(0, n)).filter(Boolean).slice(0, 100);
    c.popups = { videoChance: Math.min(100, Math.max(0, +c.popups.videoChance || 0)), titles: strs(c.popups.titles, 40), messages: strs(c.popups.messages, 120) };
  }
  const { auth, discordInvite, ...clean } = c;
  saveConfig(clean);
  res.json(CONFIG);
});

const IMG = /\.(png|jpe?g|webp|gif|avif)$/i, VID = /\.(mp4|webm|mov|m4v)$/i, AUD = /\.(mp3|ogg|wav|m4a|aac)$/i;
// Uploads go to DATA_DIR/uploads (persistent), and are served at the same /images/… and /media/… addresses
app.post("/api/admin/media", requireUser, requireAdmin, express.raw({ type: "*/*", limit: MAX_UPLOAD_MB + "mb" }), (req, res) => {
  let raw; try { raw = decodeURIComponent(req.get("X-Filename") || ""); } catch { raw = "file"; }
  let name = path.basename(raw).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[.-]+/, "").slice(-100);
  const type = IMG.test(name) ? "image" : VID.test(name) ? "video" : AUD.test(name) ? "audio" : null;
  if (!type || !req.body?.length) return fail(res, "Unsupported file (images, mp4/webm videos or audio only)");
  const folder = type === "image" ? "images" : "media";
  const ext = path.extname(name), base = name.slice(0, -ext.length) || "file";
  const taken = f => fs.existsSync(path.join(PUBLIC, folder, f)) || fs.existsSync(path.join(UPLOADS, folder, f));
  let n = 1; while (taken(name)) name = `${base}-${++n}${ext}`;
  fs.mkdirSync(path.join(UPLOADS, folder), { recursive: true });
  fs.writeFileSync(path.join(UPLOADS, folder, name), req.body);
  const src = `${folder}/${name}`;
  const c = structuredClone(CONFIG);
  if (type === "audio") c.audio = { ...c.audio, background: src };
  else c.media.push({ type, src });
  saveConfig(c);
  res.json({ src, type, config: CONFIG });
});

app.delete("/api/admin/media", requireUser, requireAdmin, (req, res) => {
  const src = String(req.body?.src || "");
  const c = structuredClone(CONFIG);
  c.media = c.media.filter(m => m.src !== src);
  saveConfig(c);
  if (req.body?.deleteFile && /^(images|media)\/[\w.-]+$/.test(src) && !src.includes("..")) {
    for (const dir of [UPLOADS, PUBLIC]) {
      const file = path.resolve(dir, src);
      if (file.startsWith(dir + path.sep) && fs.existsSync(file)) { fs.unlinkSync(file); break; }
    }
  }
  res.json(CONFIG);
});

/* ---------- static files (locked media needs enough points) */
app.use((req, res, next) => {
  let src; try { src = path.posix.normalize("/" + decodeURIComponent(req.path).replace(/\\/g, "/")).slice(1); } catch { return res.status(400).end(); }
  if (!/^(images|media)\//i.test(src)) return next();
  const item = CONFIG.media.find(m => m.src?.toLowerCase() === src.toLowerCase());
  if (item && !canSee(req.user, item)) return res.status(403).send("Locked 🔒");
  if (item?.minPoints > 0) res.set("Cache-Control", "private, no-store");
  next();
});
app.use(express.static(PUBLIC, { extensions: ["html"], dotfiles: "ignore" }));
app.use(express.static(UPLOADS, { dotfiles: "ignore", index: false }));

// Unknown API routes answer in JSON, not with an HTML page
app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

// Errors: details go to the server log only, never to the visitor
app.use((err, req, res, next) => {
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({ error: err.type === "entity.too.large" ? `File too large (max ${MAX_UPLOAD_MB} MB)` : err.status && err.status < 500 ? "Bad request" : "Something went wrong" });
});

// HOST=127.0.0.1 on a VPS behind Caddy/nginx, so the app can't be reached around the proxy
const server = app.listen(PORT, process.env.HOST || undefined, () => console.log(`💗 Palace open at ${BASE_URL}`));

// Hosts stop the app with SIGTERM when redeploying: finish requests and close the database cleanly
for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => {
  console.log(`${sig}: closing…`);
  server.close(() => { try { db.close(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(0), 8000).unref();
});
