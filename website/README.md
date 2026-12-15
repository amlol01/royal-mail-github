# 👑 The Palace

A fan site with accounts for Princess Dolly's court. Fans join (18+, with consent), build a profile, link or type their Discord / 𝕏 / Fansly / Throne names, melt, do free decrees, drop coins and earn devotion points. You (the admin) run everything from the **Throne Room** at `/admin`.

**Contents**
1. [Run it on your computer](#1-run-it-on-your-computer)
2. [Three rules before it leaves your computer](#2-three-rules-before-it-leaves-your-computer)
3. [Put it on GitHub](#3-put-it-on-github)
4. [Choose a host](#4-choose-a-host)
5. [Put it online (VPS, step by step)](#5-put-it-online-vps-step-by-step)
6. [After it's online](#6-after-its-online)
7. [Update the site](#7-update-the-site)
8. [Backups](#8-backups)
9. [Security: what's built in, and your part](#9-security-whats-built-in-and-your-part)
10. [Legal & privacy](#10-legal--privacy)
11. [Features & settings](#11-features--settings)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. Run it on your computer

You need **Node.js 22.13 or newer** (24 LTS recommended): https://nodejs.org

1. Copy `.env.example` to `.env` and fill in at least `ADMIN_PASSWORD` (12+ characters, a long phrase is best).
2. In this folder, run:
   ```
   npm install
   npm start
   ```
3. Open http://localhost:3000 and log in with `ADMIN_USERNAME` / `ADMIN_PASSWORD`. The 👑 Admin button opens the Throne Room.

**Already made your account as a normal fan?** Stop the server (Ctrl+C) and run `npm run make-admin -- YourUsername`, then start it again.

Your data lives in `data/`: `palace.db` (accounts, points, writing…), `config.json` (all your content and settings) and `uploads/` (files you upload in the admin).

---

## 2. Three rules before it leaves your computer

1. **`.env` never goes anywhere.** It holds your admin password and your Discord / 𝕏 / Throne keys. Not on GitHub, not in a zip you send, not in a screenshot. On the server you create a new one by hand.
2. **`data/` never goes on GitHub.** It's your fans' personal data. It only moves directly from your computer to your server (see [step 5.7](#57-move-your-existing-data-optional)).
3. **The GitHub repository must be private.** The code isn't secret, but your portraits are in `public/images/`, and you don't want strangers forking your site.

The `.gitignore` file already tells Git to skip `.env`, `data/` and `node_modules/`. **But only Git respects it**, so follow the steps below exactly.

---

## 3. Put it on GitHub

> **Got the project as a .zip?** Unzip it first. Never upload the .zip itself: GitHub can't look inside it, `.gitignore` can't filter it, and it may contain your `.env`.

### ⚠ GitHub's content rules
GitHub's [Acceptable Use Policies](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) don't allow [sexually obscene content](https://docs.github.com/en/site-policy/acceptable-use-policies/github-sexually-obscene-content), and they can suspend accounts. Suggestive art is generally not "obscene", but it's their call. **If you ever add explicit images, keep all images out of GitHub:**
- add the line `public/images/` to `.gitignore`;
- copy the images straight to the server into `<DATA_DIR>/uploads/images/`. The site serves them at the same addresses, so nothing else changes.

### Option A: GitHub Desktop (easiest, recommended)
1. Create a GitHub account and **turn on two-factor authentication** (Settings → Password and authentication).
2. Install **GitHub Desktop**: https://desktop.github.com and sign in.
3. **File → Add local repository…** → choose the `dolly-site` folder. It says "not a Git repository": click **create a repository** → **Create repository**.
4. **Check the list of changed files on the left.** You must NOT see `.env`, anything in `data/`, or `node_modules/`. If you do, stop: the `.gitignore` file is missing or damaged.
5. Write a summary (e.g. "First version") → **Commit to main**.
6. Click **Publish repository**, keep **"Keep this code private" ✅ ticked** → Publish.

Later changes: GitHub Desktop shows what changed → write a summary → **Commit** → **Push origin**.

### Option B: command line
```
cd dolly-site
git init
git add .
git status            # CHECK: no .env, no data/, no node_modules/ in the list
git commit -m "First version"
```
Then create an **empty private** repository on github.com (no README, no .gitignore) and run the two lines GitHub shows you (`git remote add origin …` and `git push -u origin main`).

### ❌ Don't use "Add file → Upload files" on github.com
The web uploader takes whatever you drag in. It's very easy to upload `.env` or `data/` by accident.

### If `.env` ever ended up on GitHub
Deleting the file is **not enough** (it stays in the history). Immediately:
- change your admin password;
- in the Discord and 𝕏 developer portals, **regenerate** the client secrets and the bearer token;
- put the new values in the server's `.env` and restart.

---

## 4. Choose a host

This is a **Node.js app with a database**, not a static site. GitHub Pages, Netlify or Vercel can't run it. It needs:
- a host that **runs Node.js 22.13+** all the time;
- **persistent storage** for `DATA_DIR`. Many "free tier" hosts wipe the disk at every redeploy, which would erase all accounts;
- **HTTPS**. It's required for secure logins, and Throne only sends webhooks to `https://` addresses;
- **a host whose rules allow adult content.** This is the one people forget, and it gets accounts closed without warning.

About adult content (checked December 2026, rules change, **read the current terms yourself**):
- **Railway**: its policy doesn't explicitly ban legal adult content, but when an 18+ creator platform asked, the answer was to [choose a host that explicitly supports adult content](https://station.railway.com/feedback/question-about-hosting-an-18-creator-pl-946c69cf), and that silence in the policy is no guarantee. ([AUP](https://railway.com/legal/acceptable-use))
- **Render** can remove content or suspend at its sole discretion ([AUP](https://render.com/acceptable-use)). Ask them before deploying.
- **DigitalOcean** says it [may permit legal adult sites at its discretion](https://www.digitalocean.com/community/questions/hi-is-legal-adult-content-hosting-allowed-on-digitalocean-servers).
- Some VPS providers state plainly that **legal adult content is permitted** (for example [NovoServe](https://portal.novoserve.com/knowledgebase/16/What-is-your-policy-on-Adult-materialorcontent.html) and [Ethernet Servers](https://www.ethernetservers.com/terms)).

**Recommendation:** a small **VPS** (1 vCPU, 1–2 GB RAM, 20 GB+ disk, Ubuntu 24.04 LTS) from a provider whose terms explicitly allow legal adult content. **Email their support first**: "I want to host a fan site for an 18+ creator with suggestive anime-style art and voluntary tipping through Throne. Is that allowed?" Keep their written answer. A VPS also has a persistent disk by default, and it's the setup this README walks you through.

You also need a **domain name** (e.g. from Porkbun, Namecheap or Cloudflare Registrar), about €10/year.

---

## 5. Put it online (VPS, step by step)

You type the commands below in a terminal connected to the server. On Windows, open **PowerShell**: `ssh` is built in. Replace:
- `palace.example.com` with your domain,
- `SERVER_IP` with the IP your host gives you,
- `YOUR-GITHUB-NAME/YOUR-REPO` with your repository.

### 5.1 Point your domain at the server
At your domain registrar, create a DNS record: **type A**, name `palace` (or `@` for the bare domain), value `SERVER_IP`. It can take a few minutes to an hour to work.

### 5.2 First login and a safe user
```
ssh root@SERVER_IP
adduser palace                 # choose a strong password
usermod -aG sudo palace
exit
ssh palace@SERVER_IP
```
**Strongly recommended:** log in with an SSH key instead of a password (your host's docs explain how), then disable password login.

### 5.3 Firewall and automatic security updates
```
sudo apt update && sudo apt upgrade -y
sudo ufw allow OpenSSH
sudo ufw allow 80
sudo ufw allow 443
sudo ufw enable
sudo apt install -y unattended-upgrades
```
Port 3000 stays closed: only Caddy (below) talks to the app.

### 5.4 Install Node.js and Git
```
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs git
node -v                        # must say v22.13 or higher
```

### 5.5 Get the code
On github.com: Settings → Developer settings → **Fine-grained personal access token** → only your palace repository → permission **Contents: Read-only**. Copy the token.
```
cd ~
git clone https://github.com/YOUR-GITHUB-NAME/YOUR-REPO.git dolly-site
# username: your GitHub name · password: paste the token
git -C dolly-site config credential.helper store   # remembers the read-only token for updates
cd dolly-site
npm ci --omit=dev
mkdir -p ~/palace-data
```

### 5.6 Create the server's `.env`
```
cp .env.example .env
nano .env
```
Set at least:
```
BASE_URL=https://palace.example.com
PORT=3000
HOST=127.0.0.1
NODE_ENV=production
DATA_DIR=/home/palace/palace-data
ADMIN_USERNAME=dolly
ADMIN_PASSWORD=a-long-phrase-only-you-know
```
Plus your Discord / 𝕏 / Throne values if you use them. Save with Ctrl+O, Enter, Ctrl+X. Then lock the file so only your user can read it:
```
chmod 600 .env
```

### 5.7 Move your existing data (optional)
To keep the accounts and settings from your computer: **stop the local server first** (Ctrl+C). Then, in PowerShell **on your computer**:
```
scp -r C:\path\to\dolly-site\data\* palace@SERVER_IP:/home/palace/palace-data/
```
Skip this step to start fresh. The admin account is then created from `.env` on the first start.

### 5.8 Run it as a service (starts at boot, restarts if it crashes)
```
sudo nano /etc/systemd/system/palace.service
```
Paste:
```
[Unit]
Description=Princess Palace
After=network.target

[Service]
User=palace
WorkingDirectory=/home/palace/dolly-site
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```
Then:
```
sudo systemctl daemon-reload
sudo systemctl enable --now palace
sudo systemctl status palace          # should say "active (running)"
journalctl -u palace -n 50            # the app's log
```

### 5.9 HTTPS with Caddy (gets and renews the certificate by itself)
```
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
sudo nano /etc/caddy/Caddyfile
```
Replace everything in the file with:
```
palace.example.com {
    reverse_proxy 127.0.0.1:3000
}
```
```
sudo systemctl reload caddy
```
Open `https://palace.example.com`. 🎉

---

## 6. After it's online

1. **Log in as admin**, then remove `ADMIN_PASSWORD` from the server's `.env` (`nano .env`, `sudo systemctl restart palace`). It's only used to create the admin the first time. To change your password later, use Profile → Username login.
2. **Discord**: in the developer portal → OAuth2 → Redirects, add `https://palace.example.com/auth/discord/callback`.
3. **𝕏**: in the developer portal → User authentication settings, add `https://palace.example.com/auth/x/callback`.
4. **Throne**: Throne Room → 🎁 Throne gifts shows your webhook URL (`https://palace.example.com/webhooks/throne`). Paste it in Throne, and put Throne's public key in `THRONE_PUBLIC_KEY`.
5. **Throne Room → Content**: set your Throne page link, Throne items, real Discord invite and links. Then **Save & publish**.
6. **Quick test, from a private browser window:** create a test fan → Melt → a decree → the coin drop → Tribute (only check the budget, don't pay) → delete the test account in Profile.

---

## 7. Update the site

1. Change things on your computer and test them locally.
2. Commit and push (GitHub Desktop: **Commit** → **Push origin**).
3. On the server:
   ```
   cd ~/dolly-site
   git pull
   npm ci --omit=dev
   sudo systemctl restart palace
   ```
Your data in `DATA_DIR` is never touched by updates. New settings are added automatically on start.

---

## 8. Backups

`npm run backup` makes a safe copy of the database and settings in `<DATA_DIR>/backups/` (works while the site runs, keeps the 14 newest).

**Every night at 4:00**, on the server:
```
crontab -e
```
Add the line:
```
0 4 * * * cd /home/palace/dolly-site && /usr/bin/npm run backup >> /home/palace/backup.log 2>&1
```
**A backup that only lives on the server dies with the server.** Every week or so, download it to your computer (PowerShell on your computer):
```
scp -r palace@SERVER_IP:/home/palace/palace-data/backups  C:\PalaceBackups\
scp -r palace@SERVER_IP:/home/palace/palace-data/uploads  C:\PalaceBackups\
```
Many hosts also sell automatic server snapshots for a few euros a month. Worth it.

**Restore:** stop the site (`sudo systemctl stop palace`), copy a `palace-….db` over `palace.db` (delete `palace.db-wal` and `palace.db-shm`), copy a `config-….json` over `config.json`, then start it again.

---

## 9. Security: what's built in, and your part

### Already built in
- **Passwords** are hashed with scrypt, never stored readable. Login answers take the same time whether a username exists or not.
- **Login protection:** password guessing is limited per visitor and per username. Fake IP headers don't help, because the app only trusts the proxy you configure (`TRUST_PROXY`). New accounts are limited to 5 per hour per visitor.
- **Sessions:**
  - Random 256-bit tokens; only their hash is stored.
  - Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` on https.
  - A new password logs out every other device.
  - Expired sessions are cleaned up every hour.
- **Cross-site attacks:**
  - Every change needs a custom header that other sites can't send (CSRF protection).
  - A strict **Content-Security-Policy**: only the site's own scripts can run.
  - Clickjacking protection (the site can't be framed).
  - `nosniff`, a strict referrer policy, HSTS on https, and camera / mic / location turned off.
- **Everything fans write is escaped** before it's shown, so nobody can inject code through a name, bio or text.
- **Admin-only actions** are checked on the server, not just hidden in the page.
- **Locked portraits:** the server refuses the file itself, so guessing the address doesn't work. *But anyone who can see a portrait can screenshot it.* Locks are a reward system, not copy protection.
- **Uploads:**
  - Only image, video and audio extensions.
  - Names are cleaned, there's a size limit (`MAX_UPLOAD_MB`), and files can't be saved outside the uploads folder.
  - SVG and HTML files can't be uploaded.
- **Throne webhook:**
  - The Ed25519 signature is checked.
  - Old messages are refused (replay protection).
  - Each gift is stored only once.
- **Points can't be bought or faked:**
  - The server decides every reward (coin drop, Melt minutes, cooldowns).
  - Writing decrees only pay when you accept, and only once.
- **Private budgets:** fans' budgets and tribute logs are never shown on any admin screen.
- **Errors** never show technical details to visitors (they go to the server log). The app shuts down cleanly when the host restarts it.
- **Search engines are told to stay away:** `robots.txt` plus `noindex`.

### Your part (the things vibe-coders forget)
- [ ] GitHub repository **private**; `.env` and `data/` **never** committed (check before every first push).
- [ ] **Two-factor authentication** on GitHub, your host, your domain registrar, Discord, 𝕏 and Throne. Whoever gets into one of those can take over the site.
- [ ] **Long, unique admin password**, and `ADMIN_PASSWORD` removed from `.env` after the first start.
- [ ] Server: SSH key login, firewall on, automatic security updates (section 5).
- [ ] **Backups downloaded off the server** regularly, and tried at least once (a backup you never restored is a hope, not a backup).
- [ ] **A leaked secret means you regenerate it**, not just delete the file.
- [ ] Update Node.js and the app from time to time (`sudo apt upgrade`, then [section 7](#7-update-the-site)); `npm audit` shows known problems in dependencies.
- [ ] You are the only admin. Never share the admin login; to help a fan who forgot their password, use the 🔑 button in My court.
- [ ] Only reset a fan's password when **they** ask you in a private message. Anyone can pretend to be someone on Discord.
- [ ] **Names typed in a profile (𝕏, Discord, Throne) aren't proven**: the pill "typed by fan" says so. Only Discord / 𝕏 login proves an account.
- [ ] Optional: download the Google Fonts and serve them from the site, so Google doesn't see visitors' IP addresses (good for GDPR).

---

## 10. Legal & privacy

*Not legal advice. Check the rules where you and your fans live.*
- **Age checks:** the site asks fans to confirm they're 18+. Some places (e.g. the UK, France, several US states) now require **real age verification** for sites with adult content. Check whether that applies to your content and audience.
- **Privacy (GDPR if any fan is in the EU):**
  - The `/privacy` page tells fans what's stored and who sees it. Keep it true if you change features.
  - Fans can delete their account themselves.
  - If a fan asks for a copy of their data, you can provide it from the database.
  - **Budgets and tribute logs are private on the site.** Whoever has access to the server could still technically read the database, so protect that access.
- **Money:** tributes happen on Throne, never on this site, which handles no payments. Income from tributes may be taxable where you live.
- **Consent:** keep the consent points, the budget limits, the pause button and the "Limits" tab. They protect your fans and you.

---

## 11. Features & settings

### What you can change in the Throne Room
- **👥 My court:**
  - All fans, their linked or typed accounts, tier, points and stats.
  - ± to give or take points; 🔑 for a temporary password; ✕ to remove a fan.
- **💌 Writing:** decrees marked `| write` are written by the fan and sent to you. Accept (choose the points) or reject, with an optional note the fan sees.
- **🎁 Throne gifts:** gifts received through the Throne webhook, matched to fans by their "name on Throne".
- **✨ Points & 𝕏:**
  - Points for the daily visit, each minute of Melt, each like / repost of your 𝕏 posts, and each Fansly tier per month.
  - The coin-drop prizes.
  - Your 𝕏 posts ("proclamations").
- **✍️ Content:** name, links, Throne page and items (used for tributes), tiers, decrees and ranks.
- **🌀 Melt:**
  - Default layers (carousel, floating portraits, pink virus pop-ups, voice).
  - Pop-up titles and messages, and tribute-moment intervals.
  - What each intensity level does, mantras and audio.
- **🖼️ Media & locks:** upload and reorder media, and lock any piece until a rank.

### Points for likes & reposts on 𝕏
Add a post link in *Points & 𝕏*. Fans who linked their 𝕏 account **or typed their 𝕏 username** click **Claim points**. Two modes:
- **Automatic:** the site asks 𝕏 who liked or reposted. Needs `X_BEARER_TOKEN` **and paid 𝕏 API access**.
- **On trust:** points are given when the fan clicks, without checking.

### Login with Discord (optional)
1. https://discord.com/developers/applications → **New Application** → **OAuth2**.
2. Put the Client ID and Client Secret in `.env`.
3. Add the redirects `http://localhost:3000/auth/discord/callback` and `https://your-domain/auth/discord/callback`.
4. Put your server's ID in `DISCORD_GUILD_ID`: the site then sees whether each fan is in your server, and their roles.
5. If your Discord gives roles per Fansly tier, map them in *Content → Tiers* (`roleID | tier`).

### Login with 𝕏 (optional)
1. https://developer.x.com → your app → **User authentication settings**.
2. Choose OAuth 2.0, **Web App (confidential client)**, and the callback `<BASE_URL>/auth/x/callback`.
3. Put the Client ID and Secret in `.env`.
4. "Does this fan follow me" needs paid API access. Set `X_CHECK_FOLLOW=true` once you have it.

### Fansly: why it's manual
Fansly has **no public API and no "log in with Fansly"**, so no site can read your subscribers. Fans type their Fansly username. You filter on **⏳ Fansly to verify**, check them against your subscriber list, and pick their tier. Changing their Fansly username resets the tier.

### `.env` settings
| Setting | What it does |
|---|---|
| `BASE_URL` | The site's address. Online: `https://…` (required for secure cookies, OAuth and Throne). |
| `PORT` / `HOST` | Where the app listens. On a VPS: `3000` / `127.0.0.1`. |
| `NODE_ENV` | `production` online. |
| `DATA_DIR` | Folder for the database, settings, uploads and backups. Must be on persistent storage. |
| `TRUST_PROXY` | Leave empty (trusts 1 proxy when on https). `false` if there's no proxy. |
| `MAX_UPLOAD_MB` | Biggest upload in the admin (default 200). |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Creates the admin on first start if none exists. Remove the password afterwards. |
| `DISCORD_*` | Discord login, server membership, roles and invite link. |
| `X_*`, `DOLLY_X_USERNAME` | 𝕏 login, follow check and like/repost check. |
| `THRONE_PUBLIC_KEY` | Verifies Throne webhooks. |

---

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| `No such built-in module: node:sqlite` | Node is too old: install 22.13+ (24 recommended). |
| Site shows **502** | The app isn't running. Check `sudo systemctl status palace` and `journalctl -u palace -n 50`. |
| Login works locally but not online | `BASE_URL` must be exactly your `https://` address, with no trailing slash. |
| Discord / 𝕏: "invalid redirect" | The callback URL in their portal must match `BASE_URL` + `/auth/discord/callback` (or `/auth/x/callback`) exactly. |
| No Throne gifts arrive | The site must be on `https://`, `THRONE_PUBLIC_KEY` must be set, and the webhook URL in Throne must be right. The Throne gifts tab shows what's missing. |
| "Too many attempts" | Wait 15 minutes. That's the protection against password guessing working. |
| A fan forgot their password | My court → 🔑, then send them the temporary password privately. |
| Everything vanished after a redeploy | `DATA_DIR` wasn't on persistent storage. Restore from your backup (section 8). |
| Upload "File too large" | Raise `MAX_UPLOAD_MB`, then restart. |

## Royal Mail v2
Open /royal-mail-admin.html after logging in as an existing Palace admin. Upload short public notification audio files, or publish announcements. Subscribers opt in and choose random shared sounds. Configure ROYAL_X_BEARER on the server for automatic X polling every five minutes; first sync establishes a baseline, subsequent syncs retrieve new posts from the three configured accounts, including replies/reposts where returned by the API. API access, rate limits and availability apply. No payment monitoring. Sound files are public; do not upload private audio.
