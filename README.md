# ♛ Dolly’s Royal Mail

![Princess Dolly](extensions/subscriber/dolly-face.webp)

A pink, princess-themed, opt-in Chrome notification extension and its companion Dolly Palace website. Two editions share the same server: **Admin** for publishing and **Subscriber** for receiving announcements. No payment monitoring or automatic transactions.

## Repository layout

| Directory | Purpose |
|---|---|
| `extensions/admin/` | Publisher Chrome extension |
| `extensions/subscriber/` | Subscriber Chrome extension |
| `website/` | Node.js website, Claw game and Royal Mail API |

## 1. Upload to GitHub

1. Extract the repository ZIP on your computer.
2. On https://github.com/new, create a repository named `dolly-royal-mail`. Choose **Private** initially, and do not initialize it with a README.
3. Open PowerShell in the extracted `royal-mail-github` folder (the folder containing this README).
4. Install Git from https://git-scm.com/downloads if needed, then run:

```powershell
git init
git add .
git commit -m "Initial Dolly Royal Mail release"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/dolly-royal-mail.git
git push -u origin main
```

Replace `YOUR_USERNAME` with your GitHub username. Alternatively, use GitHub Desktop to add this local repository and publish it. Do not upload `.env`, live databases, or private media. The provided archive excludes the original live data. Review artwork distribution rights before making the repository public.

## 2. Run and deploy the website

Install Node.js 22.13 or later. From the repository root:

```powershell
cd website
npm ci
Copy-Item .env.example .env
notepad .env
```

Set `ADMIN_USERNAME`, a unique strong `ADMIN_PASSWORD`, and `BASE_URL`. For local testing, use `http://localhost:3000`. Start with `npm start`. Sign in to the website and use the admin panel. The extension requires HTTPS, so local HTTP testing only covers the site itself.

For production, deploy the **website** directory to a Node-capable host, use `npm ci` as the build command and `npm start` as the start command. Configure `BASE_URL` to your public HTTPS origin, `NODE_ENV=production`, `ADMIN_PASSWORD` and other required environment variables through the host's secret settings. Attach a persistent volume and set `DATA_DIR` to its path. GitHub Pages cannot run this Node/SQLite backend. If migrating an existing installation, back up and reuse its data directory privately; do not commit it. See [website documentation](website/README.md) for existing site features.

## 3. Connect X

Obtain an application bearer token through the X developer portal, with access to user lookup and user post timelines. Set `ROYAL_X_BEARER` on the website server only, then restart it. Never put this token in an extension or GitHub repository.

Monitored accounts: [splurgedondolly](https://x.com/splurgedondolly), [splurge4dolly](https://x.com/splurge4dolly), [worshipdolly](https://x.com/worshipdolly).

The server polls every five minutes and uses post IDs to avoid duplicates. First synchronization establishes a baseline, so historical posts are not announced. Coverage and latency depend on API access, rate limits and uptime; not a guaranteed real-time firehose.

## 4. Install the Admin edition

1. In Chrome 116+, open `chrome://extensions`.
2. Enable Developer mode, click **Load unpacked**, select `extensions/admin` (the folder with manifest.json).
3. Pin the extension. Enter the deployed HTTPS website origin, enable invitations and save. Approve access to that origin.
4. Click **Open publisher controls** and sign in to the website as administrator. Publish a message or manage the shared sound library (up to 20 files, 700 KB each). Preview and remove sounds there. The server verifies admin privileges; possession of the Admin extension does not confer access.

## 5. Distribute the Subscriber edition

Zip the contents of `extensions/subscriber` separately and attach that ZIP to a GitHub Release (or distribute it privately). Subscribers extract it and repeat the Load unpacked steps using their subscriber folder. They enter your HTTPS origin and opt in to notifications. Sound is muted by default. Choose Random Dolly library to use the publisher's sounds, or Random local sounds for built-in/local files. The extension checks for announcements every minute; the first check establishes a baseline. To stop alerts, disable invitations; to stop audio, mute and save. Chrome/OS notification settings also apply.

## 6. Smoke test

With both editions configured, publish a harmless test invitation. Check it appears in the subscriber's recent invitations within the polling interval. Upload two short audio files, enable sound and select Random Dolly library; publish further test invitations. Verify mute, disable, and sound removal. If X alerts fail, inspect server logs and check API permissions and quotas. If invitations fail, verify HTTPS origin and extension permissions. No live X or browser integration testing was performed on this packaged release.

## Privacy and security

The public announcement feed and shared sounds are accessible to anyone with the server URL; do not publish personal information or private content there. Local sound selections and invitation history are stored in Chrome local storage. No browsing history or checkout data is collected by these extensions. Keep the server up to date, use HTTPS, and keep the admin password private. GitHub publication and Chrome Web Store publication are separate processes.
