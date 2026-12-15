/* Who liked / reposted one of the Princess's X posts.
   Uses an app-only Bearer token (X_BEARER_TOKEN). Needs PAID X API access. */
const CACHE_MS = 2 * 60e3;
const cache = new Map();   // tweetId -> { t, likers:Set, reposters:Set }

export const enabled = () => !!process.env.X_BEARER_TOKEN;

// The set holds both the numeric id and "@username" (lowercase), so fans who only
// typed their username in their profile can be matched too.
async function allUserIds(url) {
  const ids = new Set();
  let next;
  for (let page = 0; page < 10; page++) {            // up to 1000 people per post
    const u = new URL(url);
    u.searchParams.set("max_results", "100");
    if (next) u.searchParams.set("pagination_token", next);
    const r = await fetch(u, { headers: { Authorization: `Bearer ${process.env.X_BEARER_TOKEN}` } });
    const text = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`);
    const d = JSON.parse(text);
    (d.data || []).forEach(x => { ids.add(x.id); if (x.username) ids.add("@" + x.username.toLowerCase()); });
    next = d.meta?.next_token;
    if (!next) break;
  }
  return ids;
}

export async function engagement(tweetId) {
  const c = cache.get(tweetId);
  if (c && Date.now() - c.t < CACHE_MS) return c;
  const [likers, reposters] = await Promise.all([
    allUserIds(`https://api.x.com/2/tweets/${tweetId}/liking_users`),
    allUserIds(`https://api.x.com/2/tweets/${tweetId}/retweeted_by`)
  ]);
  const fresh = { t: Date.now(), likers, reposters };
  cache.set(tweetId, fresh);
  return fresh;
}
