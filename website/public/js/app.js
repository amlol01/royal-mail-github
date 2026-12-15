/* =====================================================================
   PALACE: fan site
   ===================================================================== */
let C = null;      // site config from the server
let ME = null;     // logged-in user

/* Intensity table comes from the admin (config.intensityTable); index 0 = level 1 */
const INT_NAMES = ["soft", "gentle", "deep", "intense", "overwhelming"];
let intensity = 3;
const L = k => { const row = C.intensityTable[k] || []; return +row[intensity - 1] || +row[row.length - 1] || 1; };
const visibleMedia = () => C.media.filter(m => !m.locked && m.src);
const money = n => C.currency + (+n).toFixed(2).replace(/\.00$/, "");

/* ---------------------------------------------------------------- boot */
(async () => {
  mountDecor();
  try { C = await api("GET", "/api/config"); }
  catch { document.body.innerHTML = "<p style='padding:2rem'>The palace server isn't reachable.</p>"; return; }
  document.title = `${C.name}'s Palace`;
  document.querySelectorAll(".siteName").forEach(e => e.textContent = C.name);
  document.querySelectorAll(".siteTagline").forEach(e => e.textContent = C.tagline);

  const qs = new URLSearchParams(location.search);
  if (qs.get("error")) setTimeout(() => toast(qs.get("error"), true), 300);
  if (qs.get("linked")) setTimeout(() => toast(`${qs.get("linked") === "x" ? "X" : "Discord"} account linked ✓`), 300);
  if (qs.get("welcome")) setTimeout(() => toast(`Welcome to the court 💗 Fill in your profile!`), 300);
  if (location.search) history.replaceState(null, "", location.pathname + location.hash);

  try { ME = await api("GET", "/api/me"); } catch { ME = null; }
  ME ? showApp() : showAuth();
})();

/* ---------------------------------------------------------------- auth */
function showAuth() {
  $("auth").classList.remove("hidden");
  const btn = (p, mode, label) => C.auth[p]
    ? `<button type="button" class="btn block ${p === "x" ? "xbtn" : "discord"}" data-oauth="${p}" data-mode="${mode}">${label}</button>` : "";
  $("oauthSignup").innerHTML = btn("discord", "signup", "Join with Discord") + btn("x", "signup", "Join with 𝕏");
  $("oauthLogin").innerHTML = btn("discord", "login", "Continue with Discord") + btn("x", "login", "Continue with 𝕏");
  if (!C.auth.discord && !C.auth.x) { $("loginDivider").classList.add("hidden"); document.querySelector("#signupPane .divider").classList.add("hidden"); }

  const boxes = [...document.querySelectorAll(".gc")];
  const sync = () => {
    const ok = boxes.every(b => b.checked);
    $("signupBtn").disabled = !ok;
    document.querySelectorAll('[data-mode="signup"]').forEach(b => b.disabled = !ok);
  };
  boxes.forEach(b => b.onchange = sync); sync();

  document.querySelectorAll("[data-oauth]").forEach(b => b.onclick = () => {
    location.href = `/auth/${b.dataset.oauth}/start?mode=${b.dataset.mode}${b.dataset.mode === "signup" ? "&consent=1" : ""}`;
  });
  document.querySelectorAll("[data-auth]").forEach(b => b.onclick = () => {
    document.querySelectorAll("[data-auth]").forEach(x => x.classList.toggle("active", x === b));
    $("signupPane").classList.toggle("hidden", b.dataset.auth !== "signup");
    $("loginPane").classList.toggle("hidden", b.dataset.auth !== "login");
  });

  $("signupForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api("POST", "/api/auth/signup", { displayName: f.get("displayName"), username: f.get("username"), password: f.get("password"), consent: boxes.every(b => b.checked) });
      location.href = "/?welcome=1#profile";
    } catch (err) { toast(err.message, true); }
  };
  $("loginForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await api("POST", "/api/auth/login", { username: f.get("username"), password: f.get("password") }); location.reload(); }
    catch (err) { toast(err.message, true); }
  };
}

/* ---------------------------------------------------------------- app */
function showApp() {
  $("app").classList.remove("hidden");
  intensity = Math.max(1, Math.min(+localStorage.getItem("palace_intensity") || C.intensity.default, C.intensity.max));

  $("links").innerHTML = C.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join("");
  const firstImg = visibleMedia().find(m => m.type === "image");
  if (firstImg) $("homePortrait").src = firstImg.src; else $("homePortrait").remove();
  renderGallery(); renderEarn(); renderMeltOptions(); buildPlinko();

  document.querySelectorAll(".intSlot").forEach(slot => {
    slot.appendChild($("intensityTpl").content.cloneNode(true));
    const r = slot.querySelector(".intRange"); r.max = C.intensity.max;
    r.oninput = () => { intensity = +r.value; localStorage.setItem("palace_intensity", intensity); renderIntensity(); };
  });
  renderIntensity();

  if (ME.role === "admin") $("adminLink").classList.remove("hidden");
  $("logoutBtn").onclick = async () => { await api("POST", "/api/auth/logout").catch(() => {}); location.href = "/"; };

  // tabs
  const openTab = name => {
    if (!$("tab-" + name)) name = "home";
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll("section.tab").forEach(s => s.classList.toggle("active", s.id === "tab-" + name));
    if (name === "tribute") loadBudget();
    if (name === "melt") renderDrain();
    if (name === "tasks") loadSubs(true);
    history.replaceState(null, "", "#" + name);
  };
  document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => openTab(b.dataset.tab));
  document.querySelectorAll("[data-go]").forEach(b => b.onclick = () => openTab(b.dataset.go));
  openTab(location.hash.slice(1) || "home");

  renderMe();
  (ME.perks || []).forEach((m, i) => setTimeout(() => toast(m), 900 + i * 2600));
  if (location.hash !== "#tasks") loadSubs(false);   // tells the fan when the Princess has read their writing
  startTimeTracking();
}

/* ---------------------------------------------------------------- gallery & locks */
function renderGallery() {
  const pts = ME.stats.points;
  $("gallery").innerHTML = C.media.map((m, i) => {
    if (m.locked) {
      const pct = Math.min(100, pts / m.minPoints * 100);
      return `<div class="m locked"><div class="arch lockcard"><span class="big">🔒</span>${esc(rankAt(m.minPoints))}<span class="small">${pts} / ${m.minPoints} pts</span><div class="bar2"><div style="width:${pct}%"></div></div></div></div>`;
    }
    return m.type === "video"
      ? `<div class="m" data-i="${i}"><video class="arch" src="${esc(m.src)}" muted preload="metadata"></video><span class="badge">▶ video</span></div>`
      : `<div class="m" data-i="${i}"><img class="arch" src="${esc(m.src)}" alt="" loading="lazy"></div>`;
  }).join("");
}
const rankAt = pts => { const r = [...C.ranks].reverse().find(r => pts >= r[0]); return r ? `Unlocks at ${r[1]}` : "Locked"; };

/* After points change, re-fetch the config if something just unlocked */
async function checkUnlocks() {
  const unlocking = C.media.some(m => m.locked && ME.stats.points >= m.minPoints);
  const relocking = ME.role !== "admin" && C.media.some(m => !m.locked && m.minPoints > ME.stats.points);
  if (!unlocking && !relocking) return;
  try {
    C = await api("GET", "/api/config");
    renderGallery();
    if (unlocking) toast("🔓 A new portrait has been unlocked in the gallery!");
  } catch {}
}

/* ---------------------------------------------------------------- how to earn */
function renderEarn() {
  const P = C.points, items = [];
  if (P.dailyVisit > 0) items.push(`<b>+${P.dailyVisit}</b> for each day you visit the palace`);
  if (P.sessionPerMinute > 0) items.push(`<b>+${P.sessionPerMinute}</b> per minute of melting (up to ${P.sessionMaxMinutes} min per session)`);
  if (C.tasks.length) items.push(`<b>+${Math.min(...C.tasks.map(t => t.points))}–${Math.max(...C.tasks.map(t => t.points))}</b> per royal decree completed`);
  if (C.coinDrop?.enabled) {
    const pts = C.coinDrop.slots.map(s => +s.points);
    items.push(`<b>+${Math.min(...pts)}–${Math.max(...pts)}</b> from each earned coin drop`);
  }
  if (C.proclamations.length && C.auth.xEngagement) {
    if (P.xLike > 0) items.push(`<b>+${P.xLike}</b> for liking one of her 𝕏 proclamations`);
    if (P.xRepost > 0) items.push(`<b>+${P.xRepost}</b> for reposting one`);
  }
  Object.entries(C.tierPoints || {}).filter(([, n]) => n > 0).forEach(([t, n]) => items.push(`<b>+${n}</b> every month as a verified <i>${esc(t)}</i>`));
  items.push(`<b>+1</b> per whole euro of logged tributes`);
  $("earnList").innerHTML = items.map(i => `<div>${i}</div>`).join("");
  $("meltPointsNote").textContent = `+${P.sessionPerMinute} devotion points per minute · nothing flashes · press Stop or Esc to leave at any time`;
}

function renderMeltOptions() {
  const saved = JSON.parse(localStorage.getItem("palace_melt_opts") || "null") || C.session;
  $("optCarousel").checked = saved.carousel !== false;
  $("optFloating").checked = saved.floating !== false;
  $("optPopups").checked = (saved.popups ?? C.session.popups) !== false;
  $("optVoice").checked = saved.voice !== false;
  const visual = ["optCarousel", "optFloating", "optPopups"];
  [...visual, "optVoice"].forEach(id => $(id).onchange = () => {
    // at least one thing to look at stays on
    if (!visual.some(v => $(v).checked)) $(id === "optVoice" ? "optCarousel" : id).checked = true;
    localStorage.setItem("palace_melt_opts", JSON.stringify({ carousel: $("optCarousel").checked, floating: $("optFloating").checked, popups: $("optPopups").checked, voice: $("optVoice").checked }));
  });
}

/* ---------------------------------------------------------------- earned coin drop */
const ROWS = 6, ROW_Y = i => 62 + i * 46;
let dropping = false;

function buildPlinko() {
  const cd = C.coinDrop;
  if (!cd?.enabled) { $("coinTabBtn").classList.add("hidden"); return; }
  const pegs = [];
  for (let i = 0; i < ROWS; i++) {
    const us = i % 2 === 0 ? [0, 1, 2, 3, 4] : [0.5, 1.5, 2.5, 3.5];
    us.forEach(u => pegs.push(`<span class="peg" data-r="${i}" data-u="${u}" style="left:${(u + .5) * 20}%;top:${ROW_Y(i)}px"></span>`));
  }
  $("plinko").innerHTML = pegs.join("") +
    `<div class="slots">${cd.slots.map((s, i) => `<div class="slot" data-slot="${i}">${esc(s.label)}<b>+${s.points}</b></div>`).join("")}</div>`;
}

function renderCoinButton() {
  if (!C.coinDrop?.enabled || !ME.coins) return;
  const c = ME.coins;
  $("dropBtn").disabled = dropping || c.left <= 0;
  $("dropBtn").textContent = c.left > 0 ? `Drop a coin 🪙 (${c.left} available)` : "No coins available";
  $("coinInfo").textContent = `${c.earned} earned · ${c.used} used · Coins = floor(tributes in € / 5 + points / 50).`;
}

/* A random zig-zag path (in column units 0–4) that ends on the slot the server chose */
function coinPath(target) {
  for (let tries = 0; tries < 500; tries++) {
    const steps = Array(ROWS).fill(-0.5);
    for (let k = 0; k < target + 1; k++) steps[k] = 0.5;
    steps.sort(() => Math.random() - .5);
    let u = 2; const us = [2];
    if (steps.every(s => { u += s; us.push(u); return u >= 0 && u <= 4; })) return us;
  }
  return [2, 2, 2, 2, 2, 2, target];
}

function animateCoin(target) {
  return new Promise(resolve => {
    const board = $("plinko"), W = board.clientWidth, col = W / 5;
    const coin = document.createElement("div"); coin.className = "coin"; coin.textContent = "♛";
    board.appendChild(coin);
    const us = coinPath(target), X = u => (u + .5) * col - 13;
    const frames = [{ transform: `translate(${X(2)}px,-30px) rotate(0deg)` }];
    us.slice(0, ROWS).forEach((u, i) => frames.push({ transform: `translate(${X(u)}px,${ROW_Y(i) - 22}px) rotate(${(i + 1) * 60}deg)` }));
    frames.push({ transform: `translate(${X(target)}px,${board.clientHeight - 60}px) rotate(${(ROWS + 1) * 60}deg)` });
    const dur = 2600;
    const a = coin.animate(frames, { duration: dur, easing: "linear", fill: "forwards" });
    // light up each peg as the coin touches it
    us.slice(0, ROWS).forEach((u, i) => setTimeout(() => {
      const p = board.querySelector(`.peg[data-r="${i}"][data-u="${u}"]`);
      if (p) { p.classList.remove("hit"); void p.offsetWidth; p.classList.add("hit"); }
    }, dur * (i + 1) / (ROWS + 1)));
    a.onfinish = () => { setTimeout(() => coin.remove(), 1500); resolve(); };
  });
}

function heartBurst(slot) {
  const board = $("plinko"), s = board.querySelector(`[data-slot="${slot}"]`);
  const x = s.offsetLeft + s.offsetWidth / 2, y = board.clientHeight - 70;
  for (let i = 0; i < 14; i++) {
    const h = document.createElement("span"); h.className = "heart-burst"; h.textContent = rnd(["♡", "💗", "✦", "♛"]);
    board.appendChild(h);
    const ang = Math.random() * Math.PI, dist = 60 + Math.random() * 90;
    h.animate([
      { transform: `translate(${x}px,${y}px) scale(.6)`, opacity: 1 },
      { transform: `translate(${x + Math.cos(ang) * dist * (Math.random() < .5 ? -1 : 1)}px,${y - Math.sin(ang) * dist}px) scale(1.2)`, opacity: 0 }
    ], { duration: 1100 + Math.random() * 500, easing: "cubic-bezier(.2,.8,.4,1)" }).onfinish = () => h.remove();
  }
}

$("dropBtn").onclick = async () => {
  if (dropping) return;
  dropping = true; renderCoinButton();
  $("plinko").querySelectorAll(".slot.win").forEach(s => s.classList.remove("win"));
  try {
    const r = await api("POST", "/api/coin/drop");
    ME = r.me; renderMe();
    await animateCoin(r.slot);
    $("plinko").querySelector(`[data-slot="${r.slot}"]`).classList.add("win");
    heartBurst(r.slot);
    dropping = false;
    renderMe();
    toast(`${r.label} · +${r.points} devotion points 💗`);
  } catch (e) { dropping = false; renderCoinButton(); toast(e.message, true); }
};

/* ---------------------------------------------------------------- tribute moments (fan-controlled) */
async function renderDrain() {
  const T = C.throne || { items: [] };
  const body = $("drainBody");
  if (!T.items.length) { $("drainCard").classList.add("hidden"); return; }
  $("drainCard").classList.remove("hidden");
  try { B = await api("GET", "/api/budget"); } catch { return; }
  const goTrib = `<a href="#tribute" data-gotab="tribute">Tribute tab</a>`;
  body.onclick = e => { const t = e.target.dataset?.gotab; if (t) { e.preventDefault(); document.querySelector(`#tabs [data-tab="${t}"]`).click(); } };
  if (B.pauseUntil) { body.innerHTML = `<p class="note pink">Tributes are paused until ${new Date(B.pauseUntil).toLocaleDateString()}. The Melt stays free 💗</p>`; return; }
  if (B.monthly == null) { body.innerHTML = `<p class="note">Set a monthly budget in the ${goTrib} first.</p>`; return; }
  const items = T.items.map((it, i) => ({ ...it, i })).filter(it => it.amount <= B.left);
  if (!items.length) { body.innerHTML = `<p class="note">Your budget left this month (${money(B.left)}) is below every Throne tribute. The Melt stays free 💗</p>`; return; }
  const everyOpts = [5, 10, 15, 20, 30, 45, 60].filter(m => m >= (T.minEvery || 5));
  const def = everyOpts.includes(T.defaultEvery) ? T.defaultEvery : everyOpts[0];
  body.innerHTML = `
    <label class="row" style="gap:.5rem;font-weight:700"><input type="checkbox" id="drainOn"> Include tribute moments in my next session</label>
    <div class="row" style="margin-top:.8rem">
      <label><b>Every</b> <select id="drainEvery">${everyOpts.map(m => `<option value="${m}" ${m === def ? "selected" : ""}>${m} min of melting</option>`).join("")}</select></label>
      <label><b>Tribute</b> <select id="drainItem">${items.map(it => `<option value="${it.i}">${esc(it.label)} · ${money(it.amount)}</option>`).join("")}</select></label>
      <label><b>Max this session</b> <input type="number" id="drainCap" min="1" max="${B.left}" step="1" style="width:110px"></label>
    </div>
    <p class="muted small">Left in your monthly budget: <b>${money(B.left)}</b>. Tribute moments stop by themselves when the session max or your budget is reached.</p>`;
  const syncCap = () => { const it = T.items[+$("drainItem").value]; if (!$("drainCap").value) $("drainCap").value = Math.min(B.left, it.amount); };
  $("drainItem").onchange = syncCap; syncCap();
}

let drain = null, tmOpen = false, awayForTribute = false;

function setupDrainForSession() {
  drain = null;
  if (!$("drainOn")?.checked) return true;
  const item = +$("drainItem").value, it = C.throne.items[item];
  const every = +$("drainEvery").value, cap = Math.min(parseFloat($("drainCap").value) || 0, B.left);
  if (cap < it.amount) { toast(`Your session max must be at least ${money(it.amount)}`, true); return false; }
  drain = { item, amount: it.amount, every: every * 60000, next: every * 60000, cap, sent: 0 };
  return true;
}

function checkDrain(elapsed) {
  if (!drain || tmOpen || elapsed < drain.next) return;
  drain.next += drain.every;
  if (drain.sent + drain.amount > drain.cap || drain.amount > B.left) {
    drain = null; $("drainBadge").classList.add("hidden");
    toast("Your tribute limit for this session is reached. The Melt continues for free 💗");
    return;
  }
  tmOpen = true;
  const it = C.throne.items[drain.item];
  $("tmAmount").textContent = money(drain.amount);
  $("tmInfo").innerHTML = `${esc(it.label)} · sent this session: <b>${money(drain.sent)}</b> of your <b>${money(drain.cap)}</b> max`;
  $("tmBox").classList.remove("hidden");
}
function closeTribute() { tmOpen = false; $("tmBox").classList.add("hidden"); }

$("tmSend").onclick = async () => {
  const w = window.open("about:blank", "_blank");          // opened on the click so popup blockers allow it
  awayForTribute = true;
  try {
    const r = await api("POST", "/api/tribute", { via: "throne", item: drain.item, source: "melt" });
    B = r; ME = r.me; renderMe(); drain.sent += drain.amount;
    if (w) { w.opener = null; w.location.href = r.url; } else window.open(r.url, "_blank", "noopener");
    closeTribute(); $("fsBtn").classList.remove("hidden");
    toast("Logged 💗 If the payment doesn't go through, remove it in your Tribute history.");
  } catch (e) { if (w) w.close(); awayForTribute = false; closeTribute(); toast(e.message, true); }
};
$("tmSkip").onclick = () => { closeTribute(); toast("Skipped, and that's completely fine 💗"); };
$("tmStop").onclick = () => { closeTribute(); stopFx(false); };
$("fsBtn").onclick = () => { awayForTribute = false; $("fsBtn").classList.add("hidden"); document.documentElement.requestFullscreen?.().catch(() => {}); };

/* ---------------------------------------------------------------- X proclamations */
function renderX() {
  const claimed = new Set(ME.xClaims.map(c => c.tweetId + ":" + c.action));
  const P = C.points;
  if (!C.proclamations.length) { $("xIntro").textContent = "No proclamations yet. Check back soon 💗"; $("xList").innerHTML = ""; return; }
  if (!C.auth.xEngagement) { $("xIntro").textContent = "Points for likes and reposts aren't switched on yet."; }
  else if (!ME.x && !ME.xName) $("xIntro").innerHTML = `Add your 𝕏 username in <a href="#profile" data-go="profile">your Profile</a> to earn <b>+${P.xLike}</b> per like and <b>+${P.xRepost}</b> per repost.`;
  else $("xIntro").innerHTML = `Like (<b>+${P.xLike}</b>) and repost (<b>+${P.xRepost}</b>) the Princess's posts, then come back and claim your points.`;

  $("xList").innerHTML = [...C.proclamations].reverse().map(p => {
    const l = claimed.has(p.id + ":like"), r = claimed.has(p.id + ":repost"), all = l && r;
    return `<div class="procl">
      <div><b>${esc(p.note || "Royal proclamation")}</b><div class="row" style="margin-top:.3rem">
        <span class="pill ${l ? "ok" : "wait"}">${l ? "✓" : "♡"} Like</span><span class="pill ${r ? "ok" : "wait"}">${r ? "✓" : "↻"} Repost</span></div></div>
      <div class="row">
        <a class="btn ghost small" href="https://x.com/i/web/status/${esc(p.id)}" target="_blank" rel="noopener">Open on 𝕏</a>
        ${C.auth.xEngagement && (ME.x || ME.xName) && !all ? `<button class="btn small" data-claim="${esc(p.id)}">Claim points</button>` : ""}
      </div></div>`;
  }).join("");
  document.querySelectorAll("#tab-x [data-go]").forEach(a => a.onclick = e => { e.preventDefault(); document.querySelector('#tabs [data-tab="profile"]').click(); });
}

$("xList").onclick = async e => {
  const id = e.target.dataset.claim; if (!id) return;
  e.target.disabled = true;
  try {
    const r = await api("POST", "/api/x/claim", { tweetId: id });
    ME = r.me; renderMe();
    if (r.gained) toast(`+${r.gained} devotion points 💗`);
    if (r.missing.length) setTimeout(() => toast(`Not found yet: ${r.missing.join(" & ")}. If you just did it, try again in 2 minutes.`, true), r.gained ? 2500 : 0);
  } catch (err) { toast(err.message, true); e.target.disabled = false; }
};

/* the X / Discord usernames typed in the profile become links (shown live while typing) */
const cleanX = v => v.trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@/, "");
function renderNameLinks() {
  const f = $("profileForm");
  const x = cleanX(f.xName.value), d = f.discordName.value.trim().replace(/^@/, "");
  const saved = (v, s) => v && s && v.toLowerCase() === s.toLowerCase();
  $("xNameLink").innerHTML = !x ? "" : /^[A-Za-z0-9_]{1,15}$/.test(x)
    ? `🔗 <a href="https://x.com/${encodeURIComponent(x)}" target="_blank" rel="noopener">x.com/${esc(x)}</a> ${saved(x, ME.xName) ? `<span class="pill ok">saved</span>` : `<span class="muted">· save your profile to link it</span>`}`
    : `<span style="color:var(--no)">Letters, numbers and _ only (15 max)</span>`;
  $("discordNameLink").innerHTML = !d ? ""
    : `💬 <b>@${esc(d)}</b> <button type="button" class="btn ghost small" id="copyDiscord">Copy</button> ${saved(d, ME.discordName) ? `<span class="pill ok">saved</span>` : `<span class="muted">· save your profile to link it</span>`}`
      + (C.discordInvite ? ` · <a href="${esc(C.discordInvite)}" target="_blank" rel="noopener">Join the Princess's Discord →</a>` : "");
  const cp = $("copyDiscord"); if (cp) cp.onclick = () => { navigator.clipboard.writeText(d); toast("Copied ✓"); };
}
$("profileForm").xName.oninput = $("profileForm").discordName.oninput = renderNameLinks;

function renderIntensity() {
  document.querySelectorAll(".intRange").forEach(r => r.value = intensity);
  document.querySelectorAll(".intLabel").forEach(l => l.textContent = `${intensity} / ${C.intensity.max} · ${INT_NAMES[intensity - 1]}`);
}

const rankOf = pts => (C.ranks.filter(r => pts >= r[0]).pop() || [0, "—"])[1];

function renderMe() {
  const s = ME.stats;
  $("meChip").innerHTML = `${avatarHtml(ME)}<div><b>${esc(ME.displayName)}</b><span class="small muted">${esc(rankOf(s.points))} · ${s.points} pts</span></div>`;
  $("homeName").textContent = ME.displayName;
  $("sPoints").textContent = s.points; $("sRank").textContent = rankOf(s.points);
  $("sTasks").textContent = s.tasksDone; $("sMelt").textContent = s.meltMin; $("sStreak").textContent = s.streak;

  const pills = [];
  if (ME.tier) pills.push(`<span class="pill gold">👑 ${esc(ME.tier.name)}</span>`);
  if (ME.discord?.inServer) pills.push(`<span class="pill ok">💬 In the Discord</span>`);
  if (ME.x?.follows) pills.push(`<span class="pill ok">𝕏 Follows the Princess</span>`);
  if (ME.role === "admin") pills.push(`<span class="pill gold">✨ The Princess herself</span>`);
  $("homePills").innerHTML = pills.join("") || `<span class="pill wait">New to the court · link your accounts in Profile</span>`;

  $("log").innerHTML = ME.log.length
    ? ME.log.map(l => `<li><span><span class="muted small">${new Date(l.ts).toLocaleString()}</span><br>${esc(l.text)}</span><span class="plus"${l.points < 0 ? ` style="color:var(--no)"` : ""}>${l.points < 0 ? "−" + Math.abs(l.points) : "+" + l.points}</span></li>`).join("")
    : `<li class="muted">Nothing yet. Start with a Melt or a decree 💗</li>`;

  // profile form
  const f = $("profileForm");
  f.displayName.value = ME.displayName; f.bio.value = ME.bio || ""; f.fanslyUsername.value = ME.fansly.username || "";
  f.throneUsername.value = ME.throneUsername || "";
  f.xName.value = ME.xName || ""; f.discordName.value = ME.discordName || "";
  renderNameLinks();
  renderPledges();
  renderConns();
  renderX();
  renderCoinButton();
  checkUnlocks();
  $("pwUserWrap").classList.toggle("hidden", !!ME.username);
  $("pwCurWrap").classList.toggle("hidden", !ME.hasPassword);
  $("pwHint").textContent = ME.hasPassword
    ? `You log in as @${ME.username}. Change your password here.`
    : "Add a username and password so you can still log in without Discord or X.";
}

/* ---------------------------------------------------------------- profile & connections */
function renderConns() {
  const out = [];
  const link = (p, label, cls = "") => `<a class="btn small ${cls}" href="/auth/${p}/start?mode=link">${label}</a>`;
  const unlink = p => `<button class="btn ghost small" data-unlink="${p}">Unlink</button>`;

  // Discord
  let st, act;
  if (!C.auth.discord) { st = `<span class="muted small">Not available yet</span>`; act = ""; }
  else if (ME.discord) {
    const srv = ME.discord.inServer === true ? `<span class="pill ok">✓ In the Discord</span>`
      : ME.discord.inServer === false ? `<span class="pill no">Not in the Discord yet</span> ${C.discordInvite ? `<a class="small" href="${esc(C.discordInvite)}" target="_blank" rel="noopener">Join →</a>` : ""}` : "";
    st = `@${esc(ME.discord.username)} ${srv}`; act = link("discord", "Re-check", "ghost") + unlink("discord");
  } else { st = `<span class="muted small">Not linked</span>`; act = link("discord", "Link Discord", "discord"); }
  out.push(conn("discord", "D", "Discord", st, act));

  // X
  if (!C.auth.x) { st = `<span class="muted small">Not available yet</span>`; act = ""; }
  else if (ME.x) {
    const fol = ME.x.follows === true ? `<span class="pill ok">✓ Follows the Princess</span>`
      : ME.x.follows === false ? `<span class="pill no">Not following yet</span> <a class="small" href="${esc((C.links.find(l => /x\.com|twitter\.com/.test(l.url)) || {}).url || "#")}" target="_blank" rel="noopener">Follow →</a>`
      : C.auth.xFollowCheck ? `<span class="pill wait">Couldn't check</span>` : "";
    st = `@${esc(ME.x.username)} ${fol}`; act = link("x", "Re-check", "ghost") + unlink("x");
  } else { st = `<span class="muted small">Not linked</span>`; act = link("x", "Link 𝕏", "xbtn"); }
  out.push(conn("x", "𝕏", "X", st, act));

  // Fansly
  if (ME.fansly.username) {
    st = `@${esc(ME.fansly.username)} ` + (ME.fansly.tier ? `<span class="pill gold">👑 ${esc(ME.fansly.tier)}</span>` : `<span class="pill wait">⏳ Awaiting the Princess's verification</span>`);
  } else st = `<span class="muted small">Add your Fansly username in your profile</span>`;
  out.push(conn("fansly", "F", "Fansly", st, ""));

  if (ME.tier?.source === "discord-role") out.push(`<p class="muted small">👑 Your tier <b>${esc(ME.tier.name)}</b> comes from your Discord role.</p>`);
  $("conns").innerHTML = out.join("");
  document.querySelectorAll("[data-unlink]").forEach(b => b.onclick = async () => {
    if (!confirm(`Unlink ${b.dataset.unlink === "x" ? "X" : "Discord"}?`)) return;
    try { ME = await api("POST", `/api/me/unlink/${b.dataset.unlink}`); renderMe(); toast("Unlinked"); }
    catch (e) { toast(e.message, true); }
  });
}
function conn(cls, letter, title, status, actions) {
  return `<div class="conn"><div class="logo ${cls}">${letter}</div><div class="body"><b>${title}</b><div>${status}</div></div><div class="row">${actions}</div></div>`;
}

$("profileForm").onsubmit = async e => {
  e.preventDefault();
  const f = e.target;
  try {
    ME = await api("PATCH", "/api/me", { displayName: f.displayName.value, bio: f.bio.value, fanslyUsername: f.fanslyUsername.value, throneUsername: f.throneUsername.value, xName: f.xName.value, discordName: f.discordName.value });
    renderMe(); toast("Profile saved 💗");
  } catch (err) { toast(err.message, true); }
};
$("pwForm").onsubmit = async e => {
  e.preventDefault();
  const f = e.target;
  try {
    ME = await api("POST", "/api/me/password", { username: f.username.value, current: f.current.value, password: f.password.value });
    f.reset(); renderMe(); toast("Login saved ✓");
  } catch (err) { toast(err.message, true); }
};
$("deleteMe").onclick = async () => {
  const c = prompt("This permanently deletes your account. Type DELETE to confirm.");
  if (c !== "DELETE") return;
  try { await api("DELETE", "/api/me", { confirm: "DELETE" }); location.href = "/"; }
  catch (e) { toast(e.message, true); }
};

/* ---------------------------------------------------------------- tasks */
let current = null;
$("drawTask").onclick = () => {
  // penalty decrees only for fans who ticked "I accept penalty decrees", and not twice at once
  const carried = new Set((ME.pledges || []).filter(p => p.status === "active").map(p => p.task));
  const pool = C.tasks.map((t, i) => ({ ...t, i }))
    .filter(t => t.level <= intensity && (!t.penalty || (!carried.has(t.text))));
  if (!pool.length) return toast("No decrees at this intensity yet");
  let next; do { next = rnd(pool); } while (pool.length > 1 && current && next.i === current.i);
  current = next;
  const w = current.verify === "write";
  const pen = current.penalty ? (C.penalties?.list || []).find(p => p.name === current.penalty) : null;
  $("taskBox").innerHTML = `<div>${pen ? "⚔️ " : ""}${w ? "✍️ " : ""}${esc(current.text)}</div>
    <div class="muted small" style="font-family:var(--sans);margin-top:.6rem">Level ${current.level} · +${current.points} points${w ? " once the Princess accepts it" : ""}</div>
    ${pen ? `<div class="small" style="font-family:var(--sans);margin-top:.5rem;color:var(--no)"><b>⚠️ Penalty decree:</b> ${C.penalties.hours} h to do it once accepted. If not done: <b>−${pen.points} points</b>${pen.punishment ? ` and the punishment “${esc(pen.punishment)}”` : ""}.</div>` : ""}`;
  $("drawTask").style.display = "none"; $("skipTask").style.display = "";
  $("acceptTask").style.display = pen ? "" : "none";
  $("doneTask").style.display = !pen && !w ? "" : "none"; $("sendTask").style.display = !pen && w ? "" : "none";
  $("writeBox").classList.toggle("hidden", !w || !!pen);
  if (w && !pen) { $("writeIn").value = ""; $("writeCount").textContent = "0 / 3000"; $("writeIn").focus(); }
};
function resetTaskUI() {
  current = null; $("drawTask").style.display = "";
  ["doneTask", "sendTask", "skipTask", "acceptTask"].forEach(id => $(id).style.display = "none");
  $("writeBox").classList.add("hidden");
}
$("acceptTask").onclick = async () => {
  try {
    ME = await api("POST", "/api/pledges", { index: current.i });
    $("taskBox").textContent = "Decree accepted ⚔️ It's in your list below. Don't keep the Princess waiting.";
    resetTaskUI(); renderMe();
  } catch (e) { toast(e.message, true); }
};

/* accepted (penalty) decrees */
const leftText = ms => ms <= 0 ? "time's up" : ms < 3600e3 ? `${Math.ceil(ms / 60e3)} min left` : `${Math.floor(ms / 3600e3)} h ${Math.floor(ms % 3600e3 / 60e3)} min left`;
function renderPledges() {
  const hasPen = C.tasks.some(t => t.penalty);
  $("penOpt").checked = !!ME.penaltyOpt;
  $("penOptBox").classList.toggle("hidden", !hasPen && !ME.penaltyOpt);
  const list = ME.pledges || [];
  $("pledgeCard").classList.toggle("hidden", !list.length);
  const pill = { done: `<span class="pill ok">✓ kept</span>`, failed: `<span class="pill no">✕ missed</span>`, cancelled: `<span class="pill wait">released</span>` };
  $("pledgeList").innerHTML = list.map(p => {
    const head = `<div class="row between"><b class="small">${p.kind === "punishment" ? "🔗 Punishment: " : "⚔️ "}${p.write ? "✍️ " : ""}${esc(p.task)}</b>
      <span>${p.status === "active" ? `<span class="pill ${p.deadline - Date.now() < 3600e3 ? "no" : "wait"}" data-left="${p.deadline}">⏳ ${leftText(p.deadline - Date.now())}</span>` : pill[p.status] || ""}</span></div>`;
    const info = `<div class="muted small">${p.points ? `+${p.points} points if done` : "No points: it's a punishment"}${p.penalty ? ` · if missed: −${p.penalty.points} points${p.penalty.punishment ? " + a punishment" : ""}` : ""}</div>`;
    if (p.status !== "active") return `<li style="display:block;opacity:.75">${head}${info}</li>`;
    return `<li style="display:block">${head}${info}
      ${p.write ? `<textarea data-pbody="${p.id}" maxlength="3000" placeholder="Write it for the Princess…" style="width:100%;min-height:110px;margin-top:.5rem"></textarea>` : ""}
      <div class="row" style="margin-top:.5rem">
        <button class="btn small ${p.write ? "gold" : ""}" data-pdone="${p.id}">${p.write ? "💌 Send to the Princess" : "✓ Done"}</button>
        <button class="btn ghost small" data-pfail="${p.id}">I failed${p.penalty ? " (take the penalty)" : ""}</button>
      </div></li>`;
  }).join("");
}
setInterval(() => document.querySelectorAll("[data-left]").forEach(el => el.textContent = "⏳ " + leftText(+el.dataset.left - Date.now())), 30e3);
$("pledgeList").onclick = async e => {
  const done = e.target.dataset.pdone, failId = e.target.dataset.pfail;
  if (!done && !failId) return;
  try {
    if (done) {
      const ta = document.querySelector(`[data-pbody="${done}"]`);
      if (ta && ta.value.trim().length < 10) return toast("Write a little more for the Princess 💗", true);
      const before = ME.stats.points;
      ME = await api("POST", `/api/pledges/${done}/done`, ta ? { body: ta.value } : {});
      toast(ta ? "Sent in time 💌 No penalty. Points when she accepts." : ME.stats.points > before ? `+${ME.stats.points - before} devotion points 💗` : "Done. Good 💗");
      if (ta) loadSubs(true);
    } else {
      if (!confirm("Admit you failed this decree? The penalty applies now.")) return;
      ME = await api("POST", `/api/pledges/${failId}/fail`);
      toast("Penalty applied. Do better for the Princess.", true);
    }
    renderMe();
  } catch (err) { toast(err.message, true); }
};
$("penOpt").onchange = async () => {
  const on = $("penOpt").checked, active = (ME.pledges || []).filter(p => p.status === "active").length;
  if (!on && active && !confirm(`Untick? You'll be released from your ${active} accepted decree(s), with no penalty.`)) { $("penOpt").checked = true; return; }
  try { ME = await api("PATCH", "/api/me", { penaltyOpt: on }); renderMe(); toast(on ? "Penalty decrees allowed ⚔️" : "Penalty decrees off. You're released 💗"); }
  catch (err) { $("penOpt").checked = !on; toast(err.message, true); }
};
$("writeIn").oninput = () => $("writeCount").textContent = `${$("writeIn").value.length} / 3000`;
$("sendTask").onclick = async () => {
  const body = $("writeIn").value.trim();
  if (body.length < 10) return toast("Write a little more for the Princess 💗", true);
  try {
    await api("POST", "/api/tasks/submit", { index: current.i, body });
    $("taskBox").textContent = `Sent 💌 The Princess will read it herself. Your points arrive when she accepts.`;
    resetTaskUI(); loadSubs(true);
  } catch (e) { toast(e.message, true); }
};

/* writing sent to the Princess, and her answers */
const SUB_PILL = { pending: `<span class="pill wait">⏳ waiting</span>`, accepted: `<span class="pill ok">✓ accepted</span>`, rejected: `<span class="pill no">✕ not accepted</span>` };
async function loadSubs(markSeen) {
  let subs;
  try { subs = await api("GET", "/api/submissions"); } catch { return; }
  const seen = +localStorage.getItem("palace_subs_seen") || 0;
  const fresh = subs.filter(s => s.reviewedAt && s.reviewedAt > seen);
  if (markSeen) localStorage.setItem("palace_subs_seen", Date.now());
  else if (fresh.length) { setTimeout(() => toast(`💌 The Princess read ${fresh.length === 1 ? "your writing" : fresh.length + " of your writings"}. See the Tasks tab.`), 1400); return; }
  $("subList").innerHTML = subs.map(s => `
    <li style="display:block">
      <div class="row between"><b class="small">${esc(s.task)}</b><span>${SUB_PILL[s.status] || ""}${s.status === "accepted" ? ` <span class="plus">+${s.awarded}</span>` : ""}</span></div>
      <div class="small" style="white-space:pre-wrap;margin:.3rem 0;max-height:7.5em;overflow:auto">${esc(s.body)}</div>
      ${s.note ? `<div class="note pink small" style="margin:.3rem 0">👑 <i>${esc(s.note)}</i></div>` : ""}
      <div class="row between"><span class="muted small">${new Date(s.createdAt).toLocaleString()}</span>
      ${s.status === "pending" ? `<button class="btn ghost small" data-unsub="${s.id}">Take back</button>` : ""}</div>
    </li>`).join("") || `<li class="muted">Nothing sent yet. Draw a ✍️ decree to write for the Princess.</li>`;
}
$("subList").onclick = async e => {
  const id = e.target.dataset.unsub; if (!id || !confirm("Take this back? The Princess won't see it.")) return;
  try { await api("DELETE", `/api/submissions/${id}`); loadSubs(true); } catch (err) { toast(err.message, true); }
};
$("doneTask").onclick = async () => {
  try {
    const pts = current.points;
    ME = await api("POST", "/api/tasks/complete", { index: current.i });
    renderMe(); toast(`+${pts} devotion points 💗`);
    $("taskBox").textContent = `Good ${C.fanName}. The Princess is pleased. 👑`; resetTaskUI();
  } catch (e) { toast(e.message, true); }
};
$("skipTask").onclick = () => { $("taskBox").textContent = "Skipped, and that's completely fine. Draw another whenever you like."; resetTaskUI(); };

/* ---------------------------------------------------------------- fullscreen experience
   One merged session: centre carousel + floating portraits + pulsing mantras + voice */
const fx = $("fx");
let timers = [], fxEnd = 0, mediaIdx = 0, slideTimeout = null, bgAudio = null, muted = false, opts = {};

function setFxVars() {
  const slide = L("slide");
  fx.style.setProperty("--spin", L("spin") + "s");
  fx.style.setProperty("--sop", L("spiralOpacity"));
  fx.style.setProperty("--tr", Math.min(1.8, Math.max(.5, slide * .18)) + "s");
  fx.style.setProperty("--kb", (slide + 2) + "s");
  fx.classList.toggle("pulse", intensity >= 3);
}

function nextSlide() {
  clearTimeout(slideTimeout);
  const pool = visibleMedia();
  if (!fx.classList.contains("on") || !pool.length) return;
  const item = pool[mediaIdx % pool.length]; mediaIdx++;
  const stage = $("stage"), old = stage.querySelector(".slide.cur");
  const el = document.createElement("div"); el.className = "slide";
  el.style.transform = "translateX(100%)"; el.style.opacity = "0";
  let media;
  if (item.type === "video") {
    media = document.createElement("video");
    Object.assign(media, { src: item.src, autoplay: true, muted: true, playsInline: true });
    media.onended = nextSlide;
    slideTimeout = setTimeout(nextSlide, 30000);
  } else {
    media = document.createElement("img"); media.src = item.src;
    slideTimeout = setTimeout(nextSlide, L("slide") * 1000);
  }
  el.appendChild(media); stage.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transform = "translateX(0)"; el.style.opacity = "1"; el.classList.add("cur"); }));
  if (old) { old.classList.remove("cur"); old.style.transform = "translateX(-100%)"; old.style.opacity = "0"; setTimeout(() => old.remove(), 2000); }
}

/* Several portraits float across the screen at the same time */
function drift() {
  const imgs = visibleMedia().filter(m => m.type === "image");
  if (!imgs.length || document.querySelectorAll("#stage .drift").length >= L("floatMax")) return;
  const img = document.createElement("img");
  img.src = rnd(imgs).src; img.className = "drift";
  const fromLeft = Math.random() < .5;
  // with the carousel on, keep floaters a bit smaller so the centre stays visible
  const w = opts.carousel ? 9 + Math.random() * 12 : 12 + Math.random() * 18;
  img.style.width = w + "vw"; img.style.top = (Math.random() * 78) + "vh"; img.style.left = 0;
  $("stage").appendChild(img);
  const rot = Math.random() * 30 - 15, start = fromLeft ? "-35vw" : "110vw", end = fromLeft ? "110vw" : "-35vw";
  const a = img.animate([
    { transform: `translateX(${start}) rotate(${rot}deg) scale(.9)`, opacity: 0 },
    { opacity: .95, offset: .15 }, { opacity: .95, offset: .85 },
    { transform: `translateX(${end}) rotate(${-rot}deg) scale(1.1)`, opacity: 0 }
  ], { duration: L("floatCross") * 1000 * (0.8 + Math.random() * .4), easing: "linear" });
  a.onfinish = () => img.remove();
}

/* "Pink virus": fake pop-up windows of different sizes, with portraits, videos or silly alerts.
   Purely visual, inside this page only: every window has a working ×, and Stop / Esc ends everything. */
let popZ = 1;
function closeWin(win) {
  if (win.dataset.closing) return;
  win.dataset.closing = "1"; clearInterval(win._iv);
  win.classList.add("closing"); setTimeout(() => win.remove(), 220);
}
function popup() {
  const layer = $("popLayer");
  if (!fx.classList.contains("on") || layer.querySelectorAll(".popwin:not([data-closing])").length >= L("popupMax")) return;
  const P = C.popups || {}, pool = visibleMedia();
  const imgs = pool.filter(m => m.type === "image"), vids = pool.filter(m => m.type === "video");
  const titles = P.titles?.length ? P.titles : ["dolly.exe"], msgs = P.messages || [];
  let kind = "image";
  if (Math.random() < .18 && (msgs.length || C.mantras.length)) kind = "alert";
  else if (vids.length && layer.querySelectorAll("video").length < 3 && Math.random() * 100 < (+P.videoChance || 0)) kind = "video";
  else if (!imgs.length) kind = vids.length ? "video" : "alert";

  const win = document.createElement("div");
  win.className = "popwin"; win.style.zIndex = ++popZ;
  // different sizes: from small to very big; smaller when the carousel is in the middle
  const w = kind === "alert" ? 18 + Math.random() * 10 : (opts.carousel ? 12 : 14) + Math.random() * (opts.carousel ? 22 : 30);
  win.style.width = `max(170px, ${w}vw)`;
  win.style.left = Math.random() * Math.max(0, 96 - w) + "vw";
  win.style.top = 3 + Math.random() * (kind === "alert" ? 70 : 45) + "vh";

  const msg = kind === "alert" ? rnd(msgs.length && Math.random() < .6 ? msgs : (C.mantras.length ? C.mantras : msgs)) : (msgs.length && Math.random() < .45 ? rnd(msgs) : "") || "";
  const hasP = msg.includes("{p}");
  let p = 3 + Math.floor(Math.random() * 50);
  const msgHtml = () => esc(msg).replace("{p}", p);
  win.innerHTML = `
    <div class="pw-bar"><span>💗 ${esc(rnd(titles))}</span><span class="pw-btns"><i>_</i><i>□</i><button class="pw-x" title="Close">×</button></span></div>
    ${kind === "alert"
      ? `<div class="pw-alert"><span class="ic">${rnd(["⚠️", "💗", "🎀", "👑"])}</span><span class="pw-text">${msgHtml()}</span></div>${hasP ? `<div class="pw-msg" style="padding-top:0"><div class="pw-prog"><i style="width:${p}%"></i></div></div>` : ""}<button class="pw-ok">${rnd(["OK", "Yes, Princess", "Obey", "Accept"])}</button>`
      : `<div class="pw-body"></div>${msg ? `<div class="pw-msg"><span class="pw-text">${msgHtml()}</span>${hasP ? `<div class="pw-prog"><i style="width:${p}%"></i></div>` : ""}</div>` : ""}`}`;
  if (kind !== "alert") {
    let m;
    if (kind === "video") {
      m = document.createElement("video");
      Object.assign(m, { src: rnd(vids).src, autoplay: true, muted: true, loop: true, playsInline: true });
    } else { m = document.createElement("img"); m.src = rnd(imgs).src; m.alt = ""; }
    // once the size is known, pull the window back up so it stays on screen
    m.onload = m.onloadedmetadata = () => {
      // offset* ignores the pop-in scale animation
      if (win.offsetTop + win.offsetHeight > innerHeight - 8) win.style.top = Math.max(8, innerHeight - win.offsetHeight - 8) + "px";
    };
    win.querySelector(".pw-body").appendChild(m);
  }
  if (hasP) win._iv = setInterval(() => {
    p = Math.min(100, p + 1 + Math.floor(Math.random() * 6));
    win.querySelectorAll(".pw-text").forEach(t => t.innerHTML = msgHtml());
    win.querySelector(".pw-prog i").style.width = p + "%";
  }, 450);
  win.querySelector(".pw-x").onclick = () => closeWin(win);
  const ok = win.querySelector(".pw-ok"); if (ok) ok.onclick = () => closeWin(win);
  win.onpointerdown = () => { win.style.zIndex = ++popZ; };
  layer.appendChild(win);
  setTimeout(() => closeWin(win), L("popupLife") * 1000 * (.7 + Math.random() * .6));
}
function clearPopups() {
  $("popLayer").querySelectorAll(".popwin").forEach(w => clearInterval(w._iv));
  $("popLayer").innerHTML = "";
}

function showMantra() {
  const m = $("mantra"); m.classList.remove("show");
  setTimeout(() => {
    if (!fx.classList.contains("on") || !C.mantras.length) return;
    const text = rnd(C.mantras); m.textContent = text; m.classList.add("show");
    if (opts.voice && !muted && C.audio.speakMantras && "speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(text.replace(/…/g, "..."));
      u.lang = C.audio.voiceLang || "en-US"; u.rate = L("voiceRate"); u.pitch = 1.25; u.volume = .9;
      speechSynthesis.speak(u);
    }
  }, 1200);
}

function startFx(mins, startIdx) {
  if (!visibleMedia().length) return toast("No portraits in the bank yet", true);
  if (!setupDrainForSession()) return;
  $("drainBadge").classList.toggle("hidden", !drain);
  const fxStart = Date.now();
  opts = { carousel: $("optCarousel").checked, floating: $("optFloating").checked, popups: $("optPopups").checked, voice: $("optVoice").checked };
  if (!opts.carousel && !opts.floating && !opts.popups) opts.carousel = true;
  fxEnd = Date.now() + mins * 60000; mediaIdx = startIdx || 0;
  fx.className = "on" + (opts.carousel ? " with-carousel" : ""); setFxVars(); $("stage").innerHTML = "";
  document.documentElement.requestFullscreen?.().catch(() => {});
  api("POST", "/api/fx/start").catch(() => {});
  showMantra(); timers.push(setInterval(showMantra, L("mantraEvery") * 1000));
  if (opts.carousel) nextSlide();
  if (opts.floating) { drift(); timers.push(setInterval(drift, L("floatEvery") * 1000)); }
  if (opts.popups) { setTimeout(popup, 1500); timers.push(setInterval(popup, L("popupEvery") * 1000)); }
  if (opts.voice && C.audio.background) {
    bgAudio = new Audio(C.audio.background); bgAudio.loop = true; bgAudio.volume = .6; bgAudio.muted = muted; bgAudio.play().catch(() => {});
  }
  timers.push(setInterval(() => {
    const left = Math.max(0, fxEnd - Date.now());
    $("fxTimer").textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, "0")}`;
    if (left <= 0) stopFx(true);
    else checkDrain(Date.now() - fxStart);
  }, 250));
}

async function stopFx(completed) {
  if (!fx.classList.contains("on")) return;
  timers.forEach(clearInterval); timers = []; clearTimeout(slideTimeout);
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (bgAudio) { bgAudio.pause(); bgAudio = null; }
  fx.className = ""; $("stage").innerHTML = ""; clearPopups(); $("mantra").classList.remove("show");
  // tribute moments end with the session and never carry over
  const hadDrain = !!drain || $("drainOn")?.checked;
  closeTribute(); drain = null; awayForTribute = false;
  $("drainBadge").classList.add("hidden"); $("fsBtn").classList.add("hidden");
  if ($("drainOn")) $("drainOn").checked = false;
  if (hadDrain) renderDrain();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  try {
    const r = await api("POST", "/api/fx/finish");
    ME = r.me; renderMe();
    if (r.gained) toast(`+${r.gained} devotion points 💗`);
  } catch {}
  if (completed) setTimeout(() => toast("Session complete. Stretch, look around the room and drink some water 💧"), 1800);
}

$("startMelt").onclick = () => startFx(+$("lenSel").value);
$("stopFx").onclick = () => stopFx(false);
$("muteBtn").onclick = () => {
  muted = !muted; $("muteBtn").textContent = muted ? "🔇" : "🔊";
  if (bgAudio) bgAudio.muted = muted;
  if (muted && "speechSynthesis" in window) speechSynthesis.cancel();
};
document.addEventListener("keydown", e => { if (e.key === "Escape") stopFx(false); });
document.addEventListener("fullscreenchange", () => {
  // leaving fullscreen stops the Melt, except right after opening Throne for a tribute
  if (!document.fullscreenElement && !awayForTribute && !tmOpen) stopFx(false);
});
$("gallery").onclick = e => {
  const m = e.target.closest(".m[data-i]"); if (!m) return;
  const item = C.media[+m.dataset.i];
  startFx(1, visibleMedia().indexOf(item));
};

/* ---------------------------------------------------------------- budget & tribute */
let B = null;
async function loadBudget() { try { B = await api("GET", "/api/budget"); renderBudget(); } catch (e) { toast(e.message, true); } }

function renderBudget() {
  $("bSpent").textContent = money(B.spent);
  $("bLeft").textContent = B.left == null ? "—" : money(B.left);
  $("bTotal").textContent = B.monthly == null ? "not set" : money(B.monthly);
  $("bBar").style.width = B.monthly ? Math.min(100, B.spent / B.monthly * 100) + "%" : (B.spent ? "100%" : "0");
  $("bLife").textContent = money(B.lifetime);
  $("pendingNote").innerHTML = B.pending
    ? `<div class="note">Your increase to <b>${money(B.pending.amount)}</b> takes effect ${new Date(B.pending.at).toLocaleString()}. <button class="btn ghost small" id="cancelPending">Cancel it</button></div>` : "";
  if (B.pending) $("cancelPending").onclick = async () => { B = await api("POST", "/api/budget/cancel-pending"); renderBudget(); };
  $("pauseNote").innerHTML = B.pauseUntil ? `<div class="note pink">Tributes are paused until <b>${new Date(B.pauseUntil).toLocaleDateString()}</b> 💗</div>` : "";

  let msg = "";
  if (B.pauseUntil) msg = "Tributes are paused. Enjoy the free content in the meantime 💗";
  else if (B.monthly == null) msg = "Set a monthly budget first.";
  else if (B.left <= 0) msg = "You've reached your budget for this month. It resets on the 1st. Tasks and trances are still free 💗";
  // Throne items the fan can still afford this month, plus "another amount" (opens the Throne page)
  const sel = $("tribItem"), prev = sel.value;
  const items = (C.throne.items || []).map((it, i) => ({ ...it, i }));
  sel.innerHTML = items.map(it => `<option value="${it.i}" ${B.left != null && it.amount > B.left ? "disabled" : ""}>${esc(it.label)} · ${money(it.amount)}${B.left != null && it.amount > B.left ? " (over your budget)" : ""}</option>`).join("")
    + (C.throneUrl ? `<option value="custom">Another amount (my Throne page)</option>` : "");
  if ([...sel.options].some(o => o.value === prev && !o.disabled)) sel.value = prev;
  else { const first = [...sel.options].find(o => !o.disabled); if (first) sel.value = first.value; }
  $("tribIn").classList.toggle("hidden", sel.value !== "custom");
  if (!sel.options.length && !msg) msg = "The Princess hasn't set up her Throne yet.";

  $("tribBtn").disabled = !!msg; $("tribIn").disabled = !!msg; sel.disabled = !!msg;
  $("tribMsg").innerHTML = msg ? `<div class="note">${msg}</div>` : "";

  $("tribLog").innerHTML = B.entries.length
    ? B.entries.map(e => `<li><span><span class="muted small">${new Date(e.ts).toLocaleDateString()}</span> · ${esc(e.note)}</span><span class="row"><b>${money(e.amount)}</b><button class="btn ghost small" data-del="${e.id}">×</button></span></li>`).join("")
    : `<li class="muted">No tributes logged.</li>`;
}

$("setBudget").onclick = async () => {
  const v = parseFloat($("budgetIn").value);
  if (!(v >= 0)) return toast("Enter a valid amount", true);
  const before = B?.monthly;
  try {
    B = await api("POST", "/api/budget/set", { amount: v });
    $("budgetIn").value = ""; renderBudget();
    toast(before == null || v <= before ? `Monthly budget set to ${money(v)}` : "Increase saved. It takes effect in 24 hours.");
  } catch (e) { toast(e.message, true); }
};

$("tribItem").onchange = () => $("tribIn").classList.toggle("hidden", $("tribItem").value !== "custom");

$("tribBtn").onclick = async () => {
  const item = $("tribItem").value, custom = item === "custom";
  const it = custom ? null : C.throne.items[+item];
  const v = custom ? parseFloat($("tribIn").value) : it?.amount;
  if (!(v > 0)) return toast("Enter an amount", true);
  if (!B || B.monthly == null || B.pauseUntil) return toast("Tributes are unavailable right now", true);
  if (v > B.left) return toast(`That's over your budget. You have ${money(B.left)} left this month.`, true);
  const what = custom ? money(v) : `${it.label} (${money(v)})`;
  if (!confirm(`Send ${what} on Throne?\n\nLeft this month afterwards: ${money(B.left - v)}\n\nThis is optional. Logged tributes earn points; remove the entry if payment does not complete. Only continue if you really want to.`)) return;
  const w = window.open("about:blank", "_blank");      // opened now so popup blockers allow it
  try {
    const r = await api("POST", "/api/tribute", custom ? { via: "throne", item: "custom", amount: v } : { via: "throne", item: +item });
    B = r; ME = r.me; renderMe(); $("tribIn").value = ""; renderBudget();
    if (w) { w.opener = null; w.location.href = r.url; } else window.open(r.url, "_blank", "noopener");
    toast("Logged. If the payment doesn't go through on Throne, remove it from your history.");
  } catch (e) { if (w) w.close(); toast(e.message, true); }
};

$("manBtn").onclick = async () => {
  const v = parseFloat($("manIn").value);
  if (!(v > 0)) return toast("Enter an amount", true);
  try {
    B = await api("POST", "/api/tribute", { amount: v, note: $("manNote").value.trim() || "Other", via: "other" });
    ME = B.me; renderMe(); $("manIn").value = ""; $("manNote").value = ""; renderBudget();
    if (B.monthly != null && B.spent > B.monthly) toast("Heads up: you're now over this month's budget.", true);
  } catch (e) { toast(e.message, true); }
};

$("tribLog").onclick = async e => {
  const id = e.target.dataset.del; if (!id) return;
  try { B = await api("DELETE", `/api/tribute/${id}`); ME = B.me; renderMe(); renderBudget(); } catch (err) { toast(err.message, true); }
};

document.querySelectorAll("[data-pause]").forEach(b => b.onclick = async () => {
  const d = +b.dataset.pause;
  if (!confirm(`Pause tributes for ${d} days? This can't be undone early.`)) return;
  B = await api("POST", "/api/budget/pause", { days: d }); renderBudget();
});

/* ---------------------------------------------------------------- time limit (per device) */
function startTimeTracking() {
  if (!$("limitMin")) return;   // the Limits tab was removed from the page: no daily time limit
  const K = "palace_time";
  const today = () => new Date().toLocaleDateString("sv-SE");
  let T = Object.assign({ limit: 60, day: today(), sec: 0, warned: false }, JSON.parse(localStorage.getItem(K) || "{}"));
  const save = () => localStorage.setItem(K, JSON.stringify(T));
  $("limitMin").value = T.limit; $("timeToday").textContent = Math.floor(T.sec / 60);
  $("saveLimit").onclick = () => { T.limit = Math.max(5, +$("limitMin").value || 60); T.warned = false; save(); toast("Limit saved 💗"); };
  setInterval(() => {
    if (document.hidden) return;
    if (T.day !== today()) { T.day = today(); T.sec = 0; T.warned = false; }
    T.sec += 10;
    if (!T.warned && T.sec >= T.limit * 60) {
      T.warned = true; stopFx(false);
      alert(`You've reached your own daily limit of ${T.limit} minutes. The Princess wants you rested. Take a break and come back tomorrow 💗`);
    }
    save(); $("timeToday").textContent = Math.floor(T.sec / 60);
  }, 10000);
}
