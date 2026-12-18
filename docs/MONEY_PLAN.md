# VicePulse: Money Plan (honest version)

Checked on 14 Dec 2026. Rules change, so re-check the links before you commit time or money.

## Three facts that change the plan

1. **YouTube is raising the bar on 1 Feb 2027.** New applicants need 1,000 subscribers plus 8,000 qualified watch hours (year) or 20M qualified Shorts views (90 days). Shorts ad revenue is only shared with channels at 10M+ Shorts views per 90 days. The early tier (500 subscribers, 3 uploads, 3,000 hours or 3M Shorts views) for memberships and Super Thanks stays.
   https://blog.youtube/news-and-events/new-opportunities-to-earn-and-changes-to-the-youtube-partner-program/
   https://support.google.com/youtube/answer/12843009
2. **YouTube won't pay for mass-produced, template-style or repetitive content,** including AI-voiced clips with little original input. Reused content (clips, commentary) is judged on how much you add.
   https://support.google.com/youtube/answer/1311392
3. **Rockstar only allows non-commercial use of its footage.** "Non-commercial" means you don't earn from the footage or use it to promote a product or service. Monetized GTA channels depend on tolerance that can be withdrawn.
   https://support.rockstargames.com/articles/7bNaeoMFTV0iUDGhStTXvz/policy-on-posting-copyrighted-material
   Third-party reporting also warns that GTA's licensed radio music can cause Content ID claims.

**What this means:** "GTA clips + AI Urdu voice on Shorts, paid by YouTube ads" is the slowest and riskiest way to earn with this tool. Ad money needs millions of views, the voice-over-clips pattern is what YouTube targets, and the footage is outside Rockstar's permission for earning.

## Routes, in the order I would try them (my judgment, not data)

### 1. Sell the output as a service (fastest, you control it)
Clip + Urdu voice-over + Urdu subtitles for creators who **own their footage** (streamers, gaming YouTubers, anyone with long videos). They give you footage and permission; you deliver finished Shorts. No YouTube threshold, no publisher problem. This is also where selling skill matters more than code.
- Unknown: how many creators will pay, and how much. Test before building more: send 20 to 30 personal messages with 1 free sample each and count replies.
- Use the compliance checker and clip-detect on client footage. Keep the human review step, because quality is what people pay for.

### 2. Your own channel on games that allow monetization
Pick games whose publishers explicitly allow it (read each policy, then add it to `GAME_POLICIES`). Record your own Urdu commentary: your real voice is what separates you from "inauthentic" content. Early tier (memberships, Super Thanks) comes first, ad money much later.

### 3. GTA channel
Fine as a non-commercial fan channel, but then no ads, memberships, affiliate links, merch, or promoting your service from it. To earn from it, ask Take-Two for permission (copyright@take2games.com) and don't assume yes.

## 30-day test of route 1
| Week | Do | Done when |
|---|---|---|
| 1 | Make 3 sample Shorts from footage you own or a friend's permission. Run the CLI, review, add Urdu voice + subtitles. | 3 samples you'd be proud to show |
| 2 | Message 30 Urdu/Hindi-speaking streamers and small gaming channels. Offer 1 free sample from their footage. | 30 sent, replies counted |
| 3 | Do paid pilots for the first 1 to 3 who say yes, at a low pilot price. | 1+ paid job delivered |
| 4 | Ask for a review, fix the slowest step, decide: keep going, change the offer, or stop. | A yes/no decision with numbers |

## Back-of-envelope worksheet (fill with YOUR numbers, these are not predictions)
- Hours you spend per delivered clip: ____ (target: down to 20 to 30 min with the tool)
- Price per clip or per pack: ____
- Clips per client per month: ____
- Clients: ____
- **Monthly revenue** = clients x clips x price: ____
- **Your hourly rate** = revenue / (clips x hours per clip): ____
- If the hourly rate is lower than your day job, fix the offer before adding more clients.

## What the code now does for this plan
- `publishing/compliance`: checks each clip before publishing (publisher policy, spoilers, licensed music, original commentary, repeated templates, title/description limits).
- `publishing/scheduler`: steady upload pace in Karachi time, daily cap, minimum gap.
- `learning/weights`: adjusts clip-scoring weights from your real views and watch-time, and finds your best posting hours. Needs about 5+ published clips per signal before it moves anything.
