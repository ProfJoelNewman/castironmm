# Cast Iron Men's Meeting — Web App & Installable Phone App (PWA)

> **Faith • Brotherhood • Strength**  
> *"As iron sharpens iron, so one person sharpens another."* — Proverbs 27:17

Live HTTPS App: **https://profjoelnewman.github.io/castironmm/**

## What's Inside
- **Installable Phone App (PWA)**: Works natively on **iPhone (Safari → Share → Add to Home Screen)** and **Android (Chrome → Install App)** with custom forged-iron home screen icons, offline support, and a thumb-friendly mobile bottom navigation bar.
- **Automatic 3rd-Thursday Countdown**: Timezone-accurate (`America/New_York`) countdown to the next 3rd Thursday from **6:00 PM – 8:00 PM**, automatically switching to a live **"CURRENTLY IN PROGRESS — The forge is hot. Join us inside."** banner during the meeting.
- **Monthly Host Church & Live Map**: Powered by a single file — [`data/meeting.json`](./data/meeting.json) — that automatically drives the embedded interactive map, Google Maps directions, Apple Maps link, Google Calendar link, and downloadable `.ics` phone calendar invite.
- **All Original Functionality Preserved & Unified**:
  - Live countdown & next-meeting status
  - Monthly host church map, directions, and calendar sync
  - **The Mandate** (Proverbs 27:17 & Hebrews 10:25) & **The Mission** (Brotherhood, Accountability, Strength)
  - **Meeting Materials** (Google Drive folder) & **Claim Your Spot / Get Sharpened** (Google Form RSVP)
  - **Why a Men's Group** (The Law of the Fire, Hebrews 10:24–25, Accountability / Brotherhood / Refinement)
  - Partner churches (**Deltona Nazarene Church** & **DeLand Nazarene Church**)
  - Built-in **Phone App & Share** modal with one-tap **Invite a Brother** + scannable QR code

---

## How Monthly Location Updates Work (30 Seconds!)

All monthly details live in **one single file**: [`data/meeting.json`](./data/meeting.json).

Because the Service Worker (`sw.js`) fetches `data/meeting.json` **network-first**, every man who has installed the phone app automatically sees the new church, map pin, directions, and calendar invite the next time he opens the app — **no reinstalling needed**.

### Option 1: Edit Directly on GitHub (No Tools Needed — Works From Any Phone or Computer)
1. Open [`data/meeting.json`](./data/meeting.json) in this repository on GitHub.
2. Click the pencil (**Edit this file**) icon.
3. Update the `"location"` fields (`name`, `street`, `city`, `state`, `zip`, `notes`, `mapQuery`).
   - Need to move a meeting off the 3rd Thursday for a holiday? Set `"overrideDate": "2027-01-21"` (or `null` to resume automatic 3rd Thursday).
   - Want a monthly announcement banner (special speaker, steak night, topic)? Set `"announcement.enabled": true` and fill in `title` and `body`.
4. Click **Commit changes** — GitHub Pages automatically redeploys live in ~30 seconds!

### Option 2: Update Locally via Helper Script (or Ask Your Assistant)
```bash
# Switch to a saved partner church (e.g. life-fellowship or deland-nazarene):
python3 scripts/update_meeting.py --venue deland-nazarene

# Or set any brand-new host church:
python3 scripts/update_meeting.py \
  --name "Life Fellowship Church" \
  --street "1420 Courtland Blvd" \
  --city "Deltona" \
  --state "Florida" \
  --zip "32738"
```

---

## Project Structure
- `index.html` — Unified Home & Why a Men's Group mobile-first PWA
- `css/app.css` — Handcrafted Forged Iron & Molten Ember design system (zero CDN dependencies)
- `js/app.js` — Live `America/New_York` schedule engine, dynamic maps/calendar/`.ics`, install/share controller
- `data/meeting.json` — Single monthly configuration file (host church, schedule, optional announcement, links, partners)
- `manifest.json` & `sw.js` — Standalone PWA manifest & smart offline Service Worker
- `icons/` — Custom forged-iron standard, maskable, Apple Touch, favicon, QR code, and Open Graph preview assets
- `scripts/` — Monthly update CLI (`update_meeting.py`), icon builder (`generate_icons.py`), and GitHub API deployer (`deploy_github_api.py`)
