/* =====================================================================
   THRONE ROOM: admin
   ===================================================================== */
let C = null, FANS = [], dirty = false;

const INT_ROWS = [
  ["slide", "Carousel: seconds per portrait", 2],
  ["mantraEvery", "Seconds between mantras", 1.5],
  ["floatEvery", "Seconds between new floating portraits", 0.3],
  ["floatCross", "Seconds for a floating portrait to cross", 2],
  ["floatMax", "Max floating portraits on screen at once", 0],
  ["popupEvery", "Pop-ups: seconds between new windows", 0.5],
  ["popupMax", "Pop-ups: max windows open at once", 0],
  ["popupLife", "Pop-ups: seconds a window stays open", 2],
  ["spin", "Spiral: seconds per turn", 5],
  ["spiralOpacity", "Spiral brightness (0–0.6)", 0],
  ["voiceRate", "Voice speed (0.5–1.5)", 0.5]
];

(async () => {
  mountDecor();
  let me;
  try { me = await api("GET", "/api/me"); } catch { me = null; }
  if (!me || me.role !== "admin") { $("denied").classList.remove("hidden"); return; }
  $("admin").classList.remove("hidden");
  $("meChip").innerHTML = `${avatarHtml(me)}<div><b>${esc(me.displayName)}</b><span class="small muted">Princess · admin</span></div>`;

  document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => {
    document.querySelectorAll("#tabs button").forEach(x => x.classList.toggle("active", x === b));
    document.querySelectorAll("section.tab").forEach(s => s.classList.toggle("active", s.id === "tab-" + b.dataset.tab));
    $("admin").querySelector(".savebar").style.display = ["court", "throne", "subs"].includes(b.dataset.tab) ? "none" : "";
    if (b.dataset.tab === "throne") loadGifts();
    if (b.dataset.tab === "subs") loadSubs();
  });
  $("admin").querySelector(".savebar").style.display = "none";

  C = await api("GET", "/api/config");
  fillAll();
  await loadFans();
  loadSubs();
})();

/* ---------------------------------------------------------------- writing to approve */
let SUBS = [];
async function loadSubs() {
  try {
    const r = await api("GET", "/api/admin/submissions?status=" + $("subFilter").value);
    SUBS = r.items;
    $("subBadge").textContent = r.pendingCount; $("subBadge").classList.toggle("hidden", !r.pendingCount);
    renderSubs();
  } catch (e) { toast(e.message, true); }
}
function renderSubs() {
  const pill = { accepted: `<span class="pill ok">✓ accepted · +{n}</span>`, rejected: `<span class="pill no">✕ rejected</span>` };
  $("subItems").innerHTML = SUBS.map(s => `
    <div class="card" style="margin:1rem 0 0;padding:1rem 1.2rem">
      <div class="row between">
        <div class="who">${avatarHtml(s.fan)}<div><b>${esc(s.fan.displayName)}</b>${s.fan.username ? ` <span class="small muted">@${esc(s.fan.username)}</span>` : ""}<div class="small muted">${new Date(s.createdAt).toLocaleString()}</div></div></div>
        ${s.status === "pending" ? `<span class="pill wait">offers +${s.points}</span>` : pill[s.status].replace("{n}", s.awarded)}
      </div>
      <p class="small" style="margin:.7rem 0 .3rem"><b>Decree:</b> ${esc(s.task)}</p>
      <div style="white-space:pre-wrap;background:#fff;border:2px solid var(--line);border-radius:14px;padding:.7rem .9rem;max-height:320px;overflow:auto">${esc(s.body)}</div>
      ${s.status === "pending" ? `
        <div class="row" style="margin-top:.7rem;align-items:end">
          <label class="field" style="margin:0;width:110px">Points<input type="number" min="0" data-subpts="${s.id}" value="${s.points}"></label>
          <label class="field" style="margin:0;flex:1;min-width:200px">Note to the fan <span class="hint">optional</span><input maxlength="300" data-subnote="${s.id}" placeholder="Good girl… / Try again with more effort"></label>
          <button class="btn" data-subok="${s.id}">✓ Accept</button>
          <button class="btn danger" data-subno="${s.id}">✕ Reject</button>
        </div>` : s.note ? `<p class="small" style="margin:.5rem 0 0">👑 Your note: <i>${esc(s.note)}</i></p>` : ""}
    </div>`).join("") || `<p class="muted center" style="margin-top:1rem">${$("subFilter").value === "pending" ? "Nothing waiting. 💗" : "Nothing reviewed yet."}</p>`;
}
$("subFilter").onchange = loadSubs;
$("subRefresh").onclick = loadSubs;
$("subItems").onclick = async e => {
  const id = e.target.dataset.subok || e.target.dataset.subno; if (!id) return;
  const accept = !!e.target.dataset.subok;
  const note = document.querySelector(`[data-subnote="${id}"]`).value;
  const points = document.querySelector(`[data-subpts="${id}"]`).value;
  e.target.disabled = true;
  try {
    await api("POST", `/api/admin/submissions/${id}`, { action: accept ? "accept" : "reject", note, points });
    toast(accept ? `Accepted · +${points} points 💗` : "Rejected");
    loadSubs(); loadFans();
  } catch (err) { toast(err.message, true); e.target.disabled = false; }
};

/* ---------------------------------------------------------------- dirty tracking */
const IGNORE = new Set(["search", "filter", "picker", "newTweetUrl", "newTweetNote", "bulkLock"]);
function setDirty(v) {
  dirty = v;
  $("dirtyNote").textContent = v ? "● Unsaved changes" : "All changes saved";
  $("dirtyNote").className = v ? "dirty" : "muted small";
}
document.addEventListener("input", e => { if (e.target.closest("#admin main") && !e.target.closest("#tab-subs") &&!IGNORE.has(e.target.id) && !e.target.matches("select.tier")) setDirty(true); });
window.addEventListener("beforeunload", e => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

/* ---------------------------------------------------------------- court */
async function loadFans() {
  try { FANS = await api("GET", "/api/admin/followers"); renderFans(); }
  catch (e) { toast(e.message, true); }
}
const rankOf = pts => (C.ranks.filter(r => pts >= r[0]).pop() || [0, "—"])[1];

function renderFans() {
  const week = Date.now() - 7 * 864e5;
  const count = f => FANS.filter(f).length;
  const tile = (n, label) => `<div class="stat"><b>${n}</b>${label}</div>`;
  $("summary").innerHTML = [
    tile(FANS.length, "Fans"),
    tile(count(f => f.lastSeen > week), "Active this week"),
    tile(count(f => f.discord?.inServer), "In your Discord"),
    tile(count(f => f.x?.follows), "Follow you on 𝕏"),
    tile(count(f => f.fansly.username && !f.fansly.tier), "Fansly to verify"),
    ...(C.fanslyTiers || []).map(t => tile(count(x => x.tier?.name === t), esc(t)))
  ].join("");

  const term = $("search").value.trim().toLowerCase(), filt = $("filter").value;
  const list = FANS.filter(f => {
    const hay = [f.displayName, f.username, f.x?.username, f.discord?.username, f.xName, f.discordName, f.fansly.username, f.throne?.username].join(" ").toLowerCase();
    if (term && !hay.includes(term)) return false;
    switch (filt) {
      case "verify": return f.fansly.username && !f.fansly.tier;
      case "tier": return !!f.tier;
      case "xyes": return f.x?.follows === true;
      case "xno": return f.x && f.x.follows === false;
      case "dyes": return f.discord?.inServer === true;
      case "dno": return !f.discord || f.discord.inServer === false;
      default: return true;
    }
  });
  const tierOpts = sel => `<option value="">— none —</option>` + (C.fanslyTiers || []).map(t => `<option ${t === sel ? "selected" : ""}>${esc(t)}</option>`).join("");

  $("rows").innerHTML = list.map(f => `
    <tr>
      <td><div class="who">${avatarHtml(f)}<div><b>${esc(f.displayName)}</b><div class="small muted">${f.username ? "@" + esc(f.username) + " · " : ""}joined ${new Date(f.createdAt).toLocaleDateString()}${f.lastSeen ? " · seen " + new Date(f.lastSeen).toLocaleDateString() : ""}</div>${f.bio ? `<div class="small">${esc(f.bio)}</div>` : ""}${f.throne ? `<div class="small">🎁 Throne: <b>${esc(f.throne.username)}</b>${f.throne.totals.length ? " · " + f.throne.totals.map(t => `${fmtMoney(t.total, t.currency)} (${t.n})`).join(" + ") : " · no gifts yet"}</div>` : ""}</div></div></td>
      <td>${f.discord ? `@${esc(f.discord.username)}<br>${f.discord.inServer === true ? `<span class="pill ok">In server</span>` : f.discord.inServer === false ? `<span class="pill no">Not in server</span>` : ""}`
        : f.discordName ? `@${esc(f.discordName)} <button class="btn ghost small" data-copy="${esc(f.discordName)}" title="Copy, then search it in Discord">Copy</button><br><span class="pill wait">typed by fan</span>`
        : `<span class="muted small">—</span>`}</td>
      <td>${f.x ? `<a href="https://x.com/${esc(f.x.username)}" target="_blank" rel="noopener">@${esc(f.x.username)}</a><br>${f.x.follows === true ? `<span class="pill ok">Follows</span>` : f.x.follows === false ? `<span class="pill no">Not following</span>` : `<span class="pill wait">Unknown</span>`}`
        : f.xName ? `<a href="https://x.com/${encodeURIComponent(f.xName)}" target="_blank" rel="noopener">@${esc(f.xName)}</a><br><span class="pill wait">typed by fan</span>`
        : `<span class="muted small">—</span>`}</td>
      <td>${f.fansly.username ? `<a href="https://fansly.com/${esc(f.fansly.username)}" target="_blank" rel="noopener">@${esc(f.fansly.username)}</a><br><select class="tier" data-id="${f.id}">${tierOpts(f.fansly.tier)}</select>${f.tier?.source === "discord-role" ? `<div class="small muted">via role: ${esc(f.tier.name)}</div>` : ""}` : `<span class="muted small">—</span>`}</td>
      <td><b>${f.stats.points}</b> pts <button class="btn ghost small" data-pts="${f.id}" title="Give or take points">±</button><br><span class="small muted">${esc(rankOf(f.stats.points))} · ${f.stats.tasksDone} decrees · ${f.stats.meltMin} min</span>${f.penalties?.optIn ? `<br><span class="small" title="Penalty decrees: kept / missed / in progress">⚠️ ${f.penalties.done} kept · ${f.penalties.failed} missed${f.penalties.active ? ` · ${f.penalties.active} open` : ""}</span>` : ""}</td>
      <td><div class="row" style="gap:.3rem;flex-wrap:nowrap">${f.username ? `<button class="btn ghost small" data-reset="${f.id}" title="Forgot password: make a temporary one">🔑</button>` : ""}<button class="btn danger small" data-del="${f.id}" title="Remove from the court">✕</button></div></td>
    </tr>`).join("") || `<tr><td colspan="6" class="center muted">No fans match.</td></tr>`;
}

$("search").oninput = renderFans;
$("filter").onchange = renderFans;
$("rows").onchange = async e => {
  if (!e.target.matches("select.tier")) return;
  try { await api("PATCH", `/api/admin/followers/${e.target.dataset.id}`, { fanslyTier: e.target.value }); toast("Tier saved 👑"); loadFans(); }
  catch (err) { toast(err.message, true); }
};
$("rows").onclick = async e => {
  if (e.target.dataset.copy) { navigator.clipboard.writeText(e.target.dataset.copy); return toast("Copied ✓ Paste it in Discord's search"); }
  if (e.target.dataset.reset) {
    const f = FANS.find(x => x.id == e.target.dataset.reset);
    if (!confirm(`Make a new temporary password for ${f.displayName} (@${f.username})?\n\nOnly do this if they asked you (e.g. in a private Discord message). They'll be logged out everywhere.`)) return;
    try {
      const r = await api("POST", `/api/admin/followers/${f.id}/reset-password`);
      prompt(`Send this privately to ${f.displayName}. They should change it in Profile → Username login right away.\n\nUsername: ${r.username}`, r.password);
    } catch (err) { toast(err.message, true); }
    return;
  }
  const del = e.target.dataset.del, pts = e.target.dataset.pts;
  if (pts) {
    const f = FANS.find(x => x.id == pts);
    const n = parseInt(prompt(`Points for ${f.displayName}: type a number to give (e.g. 50) or take away (e.g. -20)`) || "");
    if (!n) return;
    const reason = prompt("Reason shown in their devotion diary (optional):") || "";
    try { await api("POST", `/api/admin/followers/${pts}/points`, { delta: n, reason }); toast(`${n > 0 ? "+" : ""}${n} points for ${f.displayName}`); loadFans(); }
    catch (err) { toast(err.message, true); }
  }
  if (del) {
    const f = FANS.find(x => x.id == del);
    if (!confirm(`Remove ${f.displayName} from the court? Their account and all their data will be deleted.`)) return;
    await api("DELETE", `/api/admin/followers/${del}`); toast("Removed"); loadFans();
  }
};

/* ---------------------------------------------------------------- Throne gifts */
let GIFTS = null;
const fmtMoney = (minor, cur) => {
  if (minor == null) return "—";
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur || "USD" }).format(minor / 100); }
  catch { return `${(minor / 100).toFixed(2)} ${cur || ""}`; }
};
const fanChip = fan => fan ? `<span class="pill ok">💗 ${esc(fan.displayName)}</span>` : "";

async function loadGifts() {
  try { GIFTS = await api("GET", "/api/admin/throne"); renderGifts(); }
  catch (e) { toast(e.message, true); }
}

function renderGifts() {
  const G = GIFTS;
  $("whStatus").innerHTML = `
    <p>${G.configured ? `<span class="pill ok">✓ Public key set</span>` : `<span class="pill no">✕ THRONE_PUBLIC_KEY missing in .env</span>`}
       ${G.https ? "" : `<span class="pill wait">Site not on https yet</span>`}
       ${G.lastReceived ? `<span class="pill gold">Last gift received ${new Date(G.lastReceived).toLocaleString()}</span>` : `<span class="pill wait">No gift received yet</span>`}</p>
    <p class="small">In Throne, turn on the <b>Webhook</b> integration and paste this URL:</p>
    <div class="row"><input id="whUrl" readonly value="${esc(G.webhookUrl)}" style="flex:1;min-width:260px"><button class="btn ghost small" id="whCopy">Copy</button></div>
    ${G.https ? "" : `<p class="note small">Throne can only reach your site once it's online with an <b>https://</b> address. On your computer (localhost), Throne can't send anything.</p>`}`;
  $("whCopy").onclick = () => { navigator.clipboard.writeText(G.webhookUrl); toast("Copied ✓"); };

  $("giftTotals").innerHTML = G.totals.length
    ? G.totals.map(t => `<div class="stat"><b>${fmtMoney(t.month, t.currency)}</b>this month · ${t.monthN} gift${t.monthN === 1 ? "" : "s"}<br><span class="small">${fmtMoney(t.total, t.currency)} all time (${t.n})</span></div>`).join("")
    : `<p class="muted">No gifts yet.</p>`;

  $("topGifters").innerHTML = G.top.map((t, i) => `<tr>
      <td style="width:2.5rem"><b>${["👑", "🥈", "🥉"][i] || i + 1}</b></td>
      <td><b>${esc(t.gifter)}</b> ${fanChip(t.fan)}</td>
      <td>${fmtMoney(t.total, t.currency)}</td><td class="muted small">${t.n} gift${t.n === 1 ? "" : "s"}</td></tr>`).join("")
    || `<tr><td class="muted">No gifts yet.</td></tr>`;

  const term = $("giftSearch").value.trim().toLowerCase(), filt = $("giftFilter").value;
  const list = G.gifts.filter(g => {
    if (term && ![g.gifter, g.item, g.message, g.fan?.displayName].join(" ").toLowerCase().includes(term)) return false;
    if (filt === "linked") return !!g.fan;
    if (filt === "unlinked") return !g.fan && g.gifter && g.gifter !== "Anonymous";
    if (filt === "anon") return !g.gifter || g.gifter === "Anonymous";
    return true;
  });
  const typeLabel = { gift_purchased: "", contribution_purchased: "contribution", gift_crowdfunded: "crowdfunded" };
  $("giftRows").innerHTML = list.map(g => `<tr>
      <td><b>${esc(g.gifter || "—")}</b><br>${fanChip(g.fan)}</td>
      <td><div class="who">${g.thumb ? `<img src="${esc(g.thumb)}" alt="" style="width:40px;height:40px;border-radius:10px;object-fit:cover" referrerpolicy="no-referrer">` : ""}
          <div>${esc(g.item || "—")}${typeLabel[g.type] ? `<br><span class="pill wait">${typeLabel[g.type]}</span>` : ""}${g.surprise ? ` <span class="pill gold">surprise</span>` : ""}</div></div></td>
      <td><b>${fmtMoney(g.amount, g.currency)}</b></td>
      <td class="small">${esc(g.message || "")}</td>
      <td class="small muted">${new Date(g.at).toLocaleString()}</td></tr>`).join("")
    || `<tr><td colspan="5" class="center muted">No gifts match.</td></tr>`;
}
$("giftSearch").oninput = () => GIFTS && renderGifts();
$("giftFilter").onchange = () => GIFTS && renderGifts();
$("giftRefresh").onclick = loadGifts;

/* ---------------------------------------------------------------- fill forms from config */
const lines = id => $(id).value.split("\n").map(s => s.trim()).filter(Boolean);
const split = l => { const i = l.indexOf("|"); return i < 0 ? [l, ""] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; };

function fillAll() {
  // points
  for (const k of ["dailyVisit", "sessionPerMinute", "sessionMaxMinutes", "taskCooldownSec", "xLike", "xRepost"]) $("p_" + k).value = C.points[k];
  $("p_xVerify").value = C.xVerify || "api";
  $("cd_enabled").checked = !!C.coinDrop.enabled;
  renderCoinTable();
  renderTierPoints(C.tierPoints || {});
  renderTweets(); renderXNote();
  // content
  $("c_name").value = C.name; $("c_fanName").value = C.fanName; $("c_tagline").value = C.tagline;
  $("c_throneUrl").value = C.throneUrl || ""; $("c_currency").value = C.currency || "€";
  $("c_links").value = C.links.map(l => `${l.label} | ${l.url}`).join("\n");
  $("c_tiers").value = (C.fanslyTiers || []).join("\n");
  $("c_roleTiers").value = Object.entries(C.discordRoleTiers || {}).map(([k, v]) => `${k} | ${v}`).join("\n");
  $("c_tasks").value = C.tasks.map(t => `${t.level} | ${t.points} | ${t.text}${t.verify ? " | write" : ""}${t.penalty ? ` | penalty: ${t.penalty}` : ""}`).join("\n");
  $("pen_hours").value = C.penalties?.hours ?? 24; $("pen_max").value = C.penalties?.maxActive ?? 3;
  $("pen_list").value = (C.penalties?.list || []).map(p => `${p.name} | ${p.points} | ${p.punishment || ""}`.replace(/ \| $/, " |")).join("\n");
  $("c_ranks").value = C.ranks.map(r => `${r[0]} | ${r[1]}`).join("\n");
  // melt
  $("s_carousel").checked = C.session.carousel !== false; $("s_floating").checked = C.session.floating !== false; $("s_voice").checked = C.session.voice !== false;
  $("s_popups").checked = C.session.popups !== false;
  $("pp_video").value = C.popups?.videoChance ?? 30;
  $("pp_titles").value = (C.popups?.titles || []).join("\n");
  $("pp_msgs").value = (C.popups?.messages || []).join("\n");
  $("c_intDefault").value = C.intensity.default; $("c_intMax").value = C.intensity.max; syncInt();
  renderIntTable();
  $("c_bg").value = C.audio.background || ""; $("c_lang").value = C.audio.voiceLang || "en-US"; $("c_speak").checked = !!C.audio.speakMantras;
  $("c_mantras").value = C.mantras.join("\n");
  // throne
  const mins = [5, 10, 15, 20, 30, 45, 60];
  $("t_items").value = (C.throne.items || []).map(i => `${i.label} | ${i.amount} | ${i.url}`).join("\n");
  $("t_default").innerHTML = mins.map(m => `<option ${m === C.throne.defaultEvery ? "selected" : ""}>${m}</option>`).join("");
  $("t_min").innerHTML = mins.map(m => `<option ${m === C.throne.minEvery ? "selected" : ""}>${m}</option>`).join("");
  // media
  renderMedia();
  setDirty(false);
}

/* coin drop: 5 slots, left to right */
function renderCoinTable() {
  $("cdTable").innerHTML = `<tr><th>Slot</th><th>Name</th><th>Points</th><th>Chance</th><th>≈ %</th></tr>` +
    C.coinDrop.slots.map((s, i) => `<tr><td><b>${i + 1}</b></td>
      <td><input data-cd="label" data-i="${i}" value="${esc(s.label)}" style="width:150px;text-align:left"></td>
      <td><input type="number" min="0" data-cd="points" data-i="${i}" value="${s.points}"></td>
      <td><input type="number" min="0" data-cd="weight" data-i="${i}" value="${s.weight}"></td>
      <td class="small muted" data-pct="${i}"></td></tr>`).join("");
  updateCoinPct();
}
function collectCoinSlots() {
  return [0, 1, 2, 3, 4].map(i => {
    const g = k => document.querySelector(`[data-cd="${k}"][data-i="${i}"]`).value;
    return { label: g("label").trim() || `Slot ${i + 1}`, points: Math.max(0, parseInt(g("points")) || 0), weight: Math.max(0, parseFloat(g("weight")) || 0) };
  });
}
function updateCoinPct() {
  const s = collectCoinSlots(), total = s.reduce((a, x) => a + x.weight, 0) || 1;
  s.forEach((x, i) => document.querySelector(`[data-pct="${i}"]`).textContent = (x.weight / total * 100).toFixed(1) + "%");
}
$("cdTable").addEventListener("input", updateCoinPct);

/* tier points: one input per tier, rebuilt when the tier list changes */
function renderTierPoints(values) {
  const tiers = lines("c_tiers").length ? lines("c_tiers") : (C.fanslyTiers || []);
  $("tierPoints").innerHTML = tiers.map(t => `<label class="field">${esc(t)}<input type="number" min="0" data-tier="${esc(t)}" value="${+values[t] || 0}"></label>`).join("")
    || `<p class="muted small">Add tiers in Content → Tiers first.</p>`;
}
const currentTierPoints = () => Object.fromEntries([...document.querySelectorAll("[data-tier]")].map(i => [i.dataset.tier, Math.max(0, +i.value || 0)]));
$("c_tiers").addEventListener("change", () => renderTierPoints(currentTierPoints()));

function renderIntTable() {
  const T = C.intensityTable;
  $("intTable").innerHTML = `<tr><th></th>${[1, 2, 3, 4, 5].map(l => `<th>Level ${l}</th>`).join("")}</tr>` +
    INT_ROWS.map(([k, label]) => `<tr><td class="small"><b>${label}</b></td>${[0, 1, 2, 3, 4].map(i => `<td><input type="number" step="any" data-int="${k}" data-i="${i}" value="${T[k]?.[i] ?? ""}"></td>`).join("")}</tr>`).join("");
}
function collectIntTable() {
  const out = {};
  for (const [k, , min] of INT_ROWS) {
    out[k] = [0, 1, 2, 3, 4].map(i => {
      const v = parseFloat(document.querySelector(`[data-int="${k}"][data-i="${i}"]`).value);
      return Number.isFinite(v) ? Math.max(min, v) : C.intensityTable[k][i];
    });
  }
  out.floatMax = out.floatMax.map(v => Math.round(v));
  out.popupMax = out.popupMax.map(v => Math.round(v));
  out.spiralOpacity = out.spiralOpacity.map(v => Math.min(.6, v));
  out.voiceRate = out.voiceRate.map(v => Math.min(1.5, v));
  return out;
}

function syncInt() {
  if (+$("c_intDefault").value > +$("c_intMax").value) $("c_intDefault").value = $("c_intMax").value;
  $("defV").textContent = $("c_intDefault").value; $("maxV").textContent = $("c_intMax").value;
}
$("c_intDefault").oninput = $("c_intMax").oninput = syncInt;

/* ---------------------------------------------------------------- X proclamations */
function renderXNote() {
  const useApi = $("p_xVerify").value === "api";
  $("xApiNote").innerHTML = useApi && !C.auth.xEngagement
    ? `<p class="note small">Automatic checking is not active: <b>X_BEARER_TOKEN</b> is missing from your .env file. Until it's added (or you switch to "on trust"), fans can't claim points for 𝕏 posts.</p>` : "";
}
$("p_xVerify").onchange = renderXNote;

function renderTweets() {
  $("tweetList").innerHTML = [...C.proclamations].reverse().map(p => `
    <li><span><a href="https://x.com/i/web/status/${esc(p.id)}" target="_blank" rel="noopener">${esc(p.note || "Post " + p.id)}</a><br><span class="muted small">added ${new Date(p.addedAt).toLocaleDateString()}</span></span>
    <button class="btn danger small" data-rmtweet="${esc(p.id)}">✕</button></li>`).join("") || `<li class="muted">No posts yet.</li>`;
}
$("addTweet").onclick = () => {
  const raw = $("newTweetUrl").value.trim();
  const id = (raw.match(/status(?:es)?\/(\d+)/) || raw.match(/^(\d{5,25})$/) || [])[1];
  if (!id) return toast("Paste a link like https://x.com/you/status/1234567890", true);
  if (C.proclamations.some(p => p.id === id)) return toast("That post is already in the list", true);
  C.proclamations.push({ id, note: $("newTweetNote").value.trim().slice(0, 60), addedAt: Date.now() });
  $("newTweetUrl").value = ""; $("newTweetNote").value = "";
  renderTweets(); setDirty(true);
};
$("tweetList").onclick = e => {
  const id = e.target.dataset.rmtweet; if (!id) return;
  C.proclamations = C.proclamations.filter(p => p.id !== id);
  renderTweets(); setDirty(true);
};

/* ---------------------------------------------------------------- media & locks */
function lockOptions(sel) {
  const ranks = (lines("c_ranks").length ? lines("c_ranks").map(l => { const [p, n] = split(l); return [parseInt(p) || 0, n]; }) : C.ranks).filter(r => r[0] > 0);
  let html = `<option value="0" ${!sel ? "selected" : ""}>🔓 Everyone</option>` +
    ranks.map(([p, n]) => `<option value="${p}" ${+sel === p ? "selected" : ""}>🔒 ${esc(n)} (${p}+ pts)</option>`).join("");
  if (sel && !ranks.some(r => r[0] === +sel)) html += `<option value="${sel}" selected>🔒 ${sel}+ pts</option>`;
  return html;
}
function renderMedia() {
  $("mcount").textContent = `(${C.media.length} · ${C.media.filter(m => m.minPoints > 0).length} locked)`;
  $("bulkLock").innerHTML = lockOptions(0);
  $("mediaList").innerHTML = C.media.map((m, i) => `
    <div class="mi ${m.minPoints > 0 ? "is-locked" : ""}">
      ${m.minPoints > 0 ? `<span class="lockflag">🔒 ${m.minPoints}+</span>` : ""}
      ${m.type === "video" ? `<video src="/${esc(m.src)}" muted preload="metadata"></video>` : `<img src="/${esc(m.src)}" alt="" loading="lazy">`}
      <div style="margin-top:.3rem">${m.type === "video" ? "▶ " : ""}${esc(m.src.split("/").pop())}</div>
      <select data-lock="${i}">${lockOptions(m.minPoints || 0)}</select>
      <div class="row">
        <button class="btn ghost small" data-a="up" data-i="${i}" title="Move earlier">◀</button>
        <button class="btn ghost small" data-a="down" data-i="${i}" title="Move later">▶</button>
        <button class="btn danger small" data-a="del" data-i="${i}" title="Remove">✕</button>
      </div>
    </div>`).join("") || `<p class="muted">No media yet.</p>`;
}
$("mediaList").onchange = e => {
  if (!e.target.dataset.lock) return;
  const m = C.media[+e.target.dataset.lock], v = +e.target.value;
  if (v > 0) m.minPoints = v; else delete m.minPoints;
  renderMedia(); setDirty(true);
};
$("applyBulk").onclick = () => {
  const v = +$("bulkLock").value;
  if (!confirm(v ? `Lock ALL ${C.media.length} pieces at ${v}+ points?` : `Unlock ALL ${C.media.length} pieces?`)) return;
  C.media.forEach(m => { if (v > 0) m.minPoints = v; else delete m.minPoints; });
  renderMedia(); setDirty(true);
};
$("mediaList").onclick = async e => {
  const a = e.target.dataset.a, i = +e.target.dataset.i; if (!a) return;
  if (a === "up" && i > 0) { [C.media[i - 1], C.media[i]] = [C.media[i], C.media[i - 1]]; setDirty(true); }
  if (a === "down" && i < C.media.length - 1) { [C.media[i + 1], C.media[i]] = [C.media[i], C.media[i + 1]]; setDirty(true); }
  if (a === "del") {
    const m = C.media[i];
    if (!confirm(`Remove ${m.src.split("/").pop()} from the media bank?`)) return;
    const deleteFile = confirm("Also delete the file from the server?\n\nOK = delete the file · Cancel = keep the file, only remove it from the bank");
    try { const saved = await api("DELETE", "/api/admin/media", { src: m.src, deleteFile }); C.media = saved.media; toast("Removed"); }
    catch (err) { toast(err.message, true); }
  }
  renderMedia();
};

$("picker").onchange = async e => {
  const files = [...e.target.files]; e.target.value = "";
  let done = 0;
  for (const f of files) {
    $("uploadStatus").textContent = `Uploading ${f.name} (${done + 1}/${files.length})…`;
    try {
      const r = await fetch("/api/admin/media", {
        method: "POST", credentials: "same-origin", body: f,
        headers: { "X-Palace": "1", "X-Filename": encodeURIComponent(f.name), "Content-Type": "application/octet-stream" }
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Upload failed");
      // keep unsaved lock/order edits: only append the new item
      if (data.type === "audio") { C.audio.background = data.src; $("c_bg").value = data.src; toast(`${f.name} is now the background track`); }
      else C.media.push({ type: data.type, src: data.src });
      done++;
    } catch (err) { toast(`${f.name}: ${err.message}`, true); }
  }
  $("uploadStatus").textContent = `${done}/${files.length} uploaded ✓`;
  renderMedia();
};

/* ---------------------------------------------------------------- collect & save */
function collect() {
  return {
    ...C,
    name: $("c_name").value.trim(), fanName: $("c_fanName").value.trim(), tagline: $("c_tagline").value.trim(),
    throneUrl: $("c_throneUrl").value.trim(), currency: $("c_currency").value.trim() || "€",
    links: lines("c_links").map(l => { const [label, url] = split(l); return { label, url }; }).filter(l => l.url),
    fanslyTiers: lines("c_tiers"),
    discordRoleTiers: Object.fromEntries(lines("c_roleTiers").map(split).filter(([k, v]) => k && v)),
    tasks: lines("c_tasks").map(l => {
      const [lv, pt, ...t] = l.split("|");
      // trailing markers, in any order: "| write" and "| penalty: Name" ("| penalty" alone = the first penalty)
      let write = false, penalty = null;
      while (t.length > 1) {
        const last = t[t.length - 1].trim(), m = last.match(/^penalty\s*:?\s*(.*)$/i);
        if (/^write$/i.test(last)) { write = true; t.pop(); }
        else if (m) { penalty = m[1].trim() || (lines("pen_list")[0] || "").split("|")[0].trim(); t.pop(); }
        else break;
      }
      const task = { level: Math.min(5, Math.max(1, parseInt(lv) || 1)), points: Math.max(0, parseInt(pt) || 0), text: t.join("|").trim() };
      if (write) task.verify = "write";
      if (penalty) task.penalty = penalty;
      return task;
    }).filter(t => t.text),
    penalties: {
      hours: parseInt($("pen_hours").value) || 24, maxActive: parseInt($("pen_max").value) || 3,
      list: lines("pen_list").map(l => { const [name, pts, ...pun] = l.split("|"); return { name: (name || "").trim(), points: parseInt(pts) || 0, punishment: pun.join("|").trim() }; }).filter(p => p.name)
    },
    ranks: lines("c_ranks").map(l => { const [p, n] = split(l); return [parseInt(p) || 0, n]; }).filter(r => r[1]).sort((a, b) => a[0] - b[0]),
    points: Object.fromEntries(["dailyVisit", "sessionPerMinute", "sessionMaxMinutes", "taskCooldownSec", "xLike", "xRepost"].map(k => [k, Math.max(0, +$("p_" + k).value || 0)])),
    tierPoints: currentTierPoints(),
    xVerify: $("p_xVerify").value,
    coinDrop: { enabled: $("cd_enabled").checked, slots: collectCoinSlots() },
    proclamations: C.proclamations,
    session: { carousel: $("s_carousel").checked, floating: $("s_floating").checked, popups: $("s_popups").checked, voice: $("s_voice").checked },
    popups: { videoChance: Math.min(100, Math.max(0, +$("pp_video").value || 0)), titles: lines("pp_titles"), messages: lines("pp_msgs") },
    intensity: { default: +$("c_intDefault").value, max: +$("c_intMax").value },
    intensityTable: collectIntTable(),
    audio: { background: $("c_bg").value.trim(), voiceLang: $("c_lang").value.trim() || "en-US", speakMantras: $("c_speak").checked },
    mantras: lines("c_mantras"),
    throne: {
      items: lines("t_items").map(l => {
        const [label, amount, ...url] = l.split("|").map(s => s.trim());
        return { label, amount: Math.round(parseFloat(amount) * 100) / 100, url: url.join("|").trim() };
      }),
      minEvery: +$("t_min").value,
      defaultEvery: Math.max(+$("t_default").value, +$("t_min").value)
    },
    media: C.media
  };
}

$("saveAll").onclick = async () => {
  const c = collect();
  if (c.points.sessionMaxMinutes < 1) c.points.sessionMaxMinutes = 1;
  try {
    const auth = C.auth;
    C = await api("PUT", "/api/admin/config", c);
    C.auth = auth;
    fillAll(); renderFans();
    toast("Published to the palace ✓");
  } catch (e) { toast(e.message, true); }
};

$("testVoice").onclick = () => {
  const m = lines("c_mantras"); if (!m.length || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(m[0].replace(/…/g, "...")); u.lang = $("c_lang").value || "en-US"; u.pitch = 1.25;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
};
