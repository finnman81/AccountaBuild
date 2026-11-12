# Slideshow style prompt

Claude reads this file and `hooks.md`, then writes one JSON file per slideshow
in `slideshows/`. `render.py` turns the JSON into PNGs.

## Who it's for
- The friend who runs the group chat. The app needs a group, so the slideshow
  must make the viewer think of specific friends and send it to them.
- Main: guys 18 to 27 who lift with friends and play ranked games.
- Second: women 18 to 30 in a tight group (roommates, sisters, gym friends).
  Same voice. Change the names on the cards and the scene.

## Voice
- Humor first. Motivation is the aftertaste. If a line could sit on a
  motivational poster, cut it.
- First person, specific, a little self-mocking. A person talks, not a brand.
- No slang that tries to sound young ("no chill", "hits different", "it's
  giving"). State a plain fact about the app and let the fact be the joke.
- Short lines. One idea per slide. 12 words or fewer on a slide.
- No em dashes. Never the word "crew". No hype words ("game-changer", "unlock").
- The app name appears on the last slide only. Slides 1 to 3 never sell.
- Use real app copy where it fits. Real push notifications live in
  `../functions/hype-catalog.js`, `check-in.js`, `reminders.js`, `index.js`,
  `mmr-compute.js`, `celebrations.js`. Quote them exactly.
- No fake testimonials, fake reviews or invented user stories. Describe what
  the app does ("skip 4 days and your group gets this"), or use a story Jake
  confirms is real.

## Shape (3 to 6 slides)
1. **Hook.** First person, funny or pointed. Makes you think of a friend.
2. **Proof.** The real thing: notification cards, the rank ladder, a screen.
3. **Twist or punchline.** One line that lands the joke or the point.
4. **Outro.** The `outro` slide: small icon and a plain lowercase line, like
   "it's called AccountaBuild. make your friends download it." Not an ad card.

## Backgrounds
- The image model makes the photo. It never draws text. The script draws all words.
- Plain, casual phone photos: a gym bag by the door, a phone on a counter, an
  empty rack. Not moody, not cinematic. That look reads as a motivation page.
- No people. That keeps it honest and avoids fake people.
- Slides with emblems or app screens use the flat brand background (no `bg`).

## JSON format
```json
{
  "id": "a-notifications",
  "hook_family": "notifications",
  "caption": "One line, plain, lowercase is fine",
  "hashtags": ["gymtok", "fitnessaccountability"],
  "slides": [
    {"type": "text", "text": "Hook line", "bg": {"prompt": "scene"}},
    {"type": "notifications", "text": "Line above the cards",
     "notifications": [{"title": "Title", "body": "Body", "when": "now"}],
     "text_after": "Optional line below", "bg": {"prompt": "scene"}},
    {"type": "screenshot", "text": "Line above", "image": "store-screenshots/02-progress-1320x2868.png",
     "crop_top": 0.17},
    {"type": "cta", "text": "Nobody left behind.", "small": "Free on the App Store"}
  ]
}
```
- Slide types: `text` (optional `"emblem": "silver"` above the line),
  `notifications`, `screenshot`, `ranks` (the 8 rank emblems; optional
  `highlight` and `text_after`), `outro`, and `cta` (the ad-style card; avoid).
- `bg` options: `{"prompt": "..."}` (image model), `{"image": "path"}` (a file),
  or leave it out for the flat brand background. `shade` (0 to 1) darkens it.
- `text` slides take `anchor` (`top`, `center`, `bottom`) and `size` (max font px).
- Store screenshots carry a store headline at the top. `crop_top: 0.17` cuts it off.
- Parked slideshows live in `slideshows/parked/`. February is there until January.
