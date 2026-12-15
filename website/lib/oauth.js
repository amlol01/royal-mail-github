/* Discord + X (Twitter) OAuth 2.0 login.
   Fansly has no public login/API for other sites, so it is handled by manual verification in admin. */
import crypto from "node:crypto";

const env = k => process.env[k] || "";

export const NAMES = { discord: "Discord", x: "X" };

export function enabled(p) {
  if (p === "discord") return !!(env("DISCORD_CLIENT_ID") && env("DISCORD_CLIENT_SECRET"));
  if (p === "x") return !!(env("X_CLIENT_ID") && env("X_CLIENT_SECRET"));
  return false;
}

export function authUrl(p, state, verifier, redirectUri) {
  if (p === "discord") {
    const scope = ["identify", env("DISCORD_GUILD_ID") && "guilds.members.read"].filter(Boolean).join(" ");
    return "https://discord.com/oauth2/authorize?" + new URLSearchParams({
      client_id: env("DISCORD_CLIENT_ID"), response_type: "code", redirect_uri: redirectUri, scope, state, prompt: "none"
    }).toString().replace(/\+/g, "%20");
  }
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const scope = ["users.read", "tweet.read", env("X_CHECK_FOLLOW") === "true" && "follows.read"].filter(Boolean).join(" ");
  return "https://x.com/i/oauth2/authorize?" + new URLSearchParams({
    response_type: "code", client_id: env("X_CLIENT_ID"), redirect_uri: redirectUri, scope, state,
    code_challenge: challenge, code_challenge_method: "S256"
  }).toString().replace(/\+/g, "%20");
}

async function json(res) {
  const text = await res.text();
  if (!res.ok) { const e = new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`); e.status = res.status; throw e; }
  return text ? JSON.parse(text) : {};
}

/* Returns { id, username, displayName, avatarUrl, ...provider extras } */
export async function exchange(p, code, verifier, redirectUri) {
  if (p === "discord") {
    const tok = await json(await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env("DISCORD_CLIENT_ID"), client_secret: env("DISCORD_CLIENT_SECRET"),
        grant_type: "authorization_code", code, redirect_uri: redirectUri
      })
    }));
    const h = { Authorization: `Bearer ${tok.access_token}` };
    const me = await json(await fetch("https://discord.com/api/users/@me", { headers: h }));
    let inServer = null, roles = [];
    const gid = env("DISCORD_GUILD_ID");
    if (gid) {
      const r = await fetch(`https://discord.com/api/users/@me/guilds/${gid}/member`, { headers: h });
      if (r.ok) { inServer = true; roles = (await r.json()).roles || []; }
      else if (r.status === 404) inServer = false;
    }
    return {
      id: me.id, username: me.username, displayName: me.global_name || me.username,
      avatarUrl: me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=128` : null,
      inServer, roles
    };
  }

  // X
  const basic = Buffer.from(`${env("X_CLIENT_ID")}:${env("X_CLIENT_SECRET")}`).toString("base64");
  const tok = await json(await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier })
  }));
  const h = { Authorization: `Bearer ${tok.access_token}` };
  const me = (await json(await fetch("https://api.x.com/2/users/me?user.fields=profile_image_url", { headers: h }))).data;
  let follows = null;
  if (env("X_CHECK_FOLLOW") === "true" && env("DOLLY_X_USERNAME")) {
    try { follows = await checkFollow(h, me.id); }
    catch (e) { console.warn("[x] follow check failed (does your X API plan include follows?):", e.message); }
  }
  return {
    id: me.id, username: me.username, displayName: me.name,
    avatarUrl: me.profile_image_url ? me.profile_image_url.replace("_normal", "_200x200") : null,
    follows
  };
}

let dollyXId = null;
async function checkFollow(h, myId) {
  if (!dollyXId) {
    const d = await json(await fetch(`https://api.x.com/2/users/by/username/${encodeURIComponent(env("DOLLY_X_USERNAME"))}`, { headers: h }));
    dollyXId = d.data.id;
  }
  if (myId === dollyXId) return true;
  let next;
  for (let page = 0; page < 5; page++) {           // checks up to 5000 followed accounts
    const u = new URL(`https://api.x.com/2/users/${myId}/following`);
    u.searchParams.set("max_results", "1000");
    if (next) u.searchParams.set("pagination_token", next);
    const d = await json(await fetch(u, { headers: h }));
    if ((d.data || []).some(x => x.id === dollyXId)) return true;
    next = d.meta?.next_token;
    if (!next) return false;
  }
  return null; // follows too many accounts to check
}
