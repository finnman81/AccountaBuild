# AccountaBuild marketing

This folder holds the TikTok slideshow pipeline for AccountaBuild. It is separate
from the app code. Do not touch `src/`, `functions/`, or app builds from here.

## The product
- AccountaBuild: a fitness accountability app for small groups. Friends log
  workouts, calories and weight; the group sees who showed up.
- Live on the App Store (id6757963838). Android is internal-test only, so every
  call to action points to iPhone for now.
- Brand line: "Nobody left behind."
- Copy style: rugged and plain. No em dashes. Never use the word "crew".

## Research findings (2026-11-11)
- Indie apps get installs from TikTok **slideshows**, not AI video: 3 to 6
  slides (hook, value, soft app call to action on the last slide), about 3
  posts a day per account.
- New accounts need about 3 days of normal use (warm-up) before posting.
- Posting straight through the TikTok API reportedly cuts reach. Founders
  schedule as **drafts** (Postiz) and publish from a real phone with trending
  audio. A human presses post.
- Common tools: Canva + TikTok Photo Mode (manual), ReelFarm (templates +
  auto-post), or an agent pipeline: image model (Gemini "Nano Banana 2") ->
  agent writes slides from a style prompt -> Postiz drafts -> phone.
- Higgsfield / AI video: use for hooks and b-roll only. Fake AI testimonials
  do badly and clash with a trust product. Label any realistic AI content
  (TikTok reads C2PA metadata and labels it anyway).
- Views turn into installs at a low rate. Measure installs, not views.

## Stack (decided 2026-11-12)
One TikTok account, 2 to 3 posts a day. Slide generator built 2026-11-12;
Postiz not set up yet.
- **Images:** OpenAI GPT Image 2, medium quality, 1024x1536, cropped to 9:16.
  Measured cost: $0.0416 per background (1372 output tokens).
  The model makes text-free backgrounds only. A script draws the slide text.
  Use the real store screenshots and rank emblems for app slides.
- **Writing:** Claude Code in this folder. Style prompt + hook list -> one JSON
  file per slideshow (3 to 6 slides) -> script renders PNGs to `output/`.
- **Scheduling:** Postiz cloud, Standard ($29/month). Use "Upload without
  posting" so the post lands in the TikTok inbox as a draft. Drafts expire
  after 24 hours; TikTok allows 5 pending drafts per 24 hours.
  Unverified: multi-image slideshow as an inbox draft. Test in the 7-day trial.
- **Publishing:** Jake, on his iPhone, from the TikTok inbox, with a trending
  sound. Personal account (business accounts lose trending sounds).
- **Tracking:** App Store Connect campaign link in the bio (`ct=tiktok_bio`),
  a post log CSV (hook, format, post time, views), and daily first-time
  downloads by source. This shows which hook family works, not which post.
- **Not in version 1:** Higgsfield video, ReelFarm, self-hosted Postiz, Canva
  (manual fallback only).

## How the generator works
- `STYLE.md`: voice, slide shape, background rules, JSON format. Read it before
  writing slides. `hooks.md`: the hook list, grouped by family.
- `slideshows/<id>.json`: one slideshow. Claude writes these.
- `py render.py "slideshows/*.json"`: renders to `output/<id>/` (01.png...,
  caption.txt, preview.png). Backgrounds cache in `output/bg-cache`, so a
  re-render is free. `--reroll 2` makes a new background for slide 2.
  `--no-ai` uses the flat brand background (free, for layout checks).
- Every API call is logged with its cost in `output/cost-log.csv`.
- `post-log.csv`: one row per posted slideshow, for tracking.
- Fonts in `fonts/` are Inter and Barlow Condensed (the app's fonts).
  Emoji come from Windows' Segoe UI Emoji.

## Working rules
- Keep secrets (API keys, account logins) in `.env` in this folder. It is
  git-ignored. Never print them.
- Generated images go in `output/` (git-ignored).
- Nothing gets posted publicly without Jake's OK.
