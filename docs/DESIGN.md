# AccountaBuild design rules

Read this before changing a screen. `npm run design:check` enforces the parts a machine can check, and it runs with the tests.

## Where values come from

Everything lives in `src/theme`. Don't type a size, corner or color into a screen.

| Need | Use |
|---|---|
| Text size and face | `<AppText variant>` from `typography.ts` |
| Corners | `radius` in `radius.ts` |
| Color | `colors` and `tierColors` in `colors.ts` |
| Gaps | `spacing` in `spacing.ts` |
| Motion | `motion.ts`, and `useReduceMotion` for anything that travels |

If no token fits, change the design first. Add a token only when three places need it.

## Type

Two faces. Barlow Condensed is for numbers, ranks, titles and buttons. Inter is for reading.

- One big thing per screen: `displayTitle`, or `heroNumeral` on a win.
- Card titles use `cardTitle`. Rows use `rowTitle`. Sentences use `body`.
- No small tracked capitals above a title.

## Cards

- One `hero` card per screen, for what the screen is about. The rest are `standard`, or no card at all.
- Never put a box in a box. Inside a card, split things with a hairline (`colors.divider`).
- One left edge. Text, bars and buttons start on the same line.

## Color

- Bone (`primary`) is the action color. One filled button per view.
- Green, amber and red mean good, slipping and wrong. They never decorate.
- Say something in color only when it is the exception. "On pace" needs no badge.
- Rank colors belong to rank.
- `RankWash` puts the member's rank color behind Today, Profile, a rank-up and every share image. Text on it is white or `onWash`, never gray.
- `MetalRankCard` is for earning a rank. Don't use it as decoration.
- No glow, no gradient text.

## Words

- Say what happened or what to do next. "Workout's in. Calories left today."
- Only mention what this member tracks.
- No emoji in labels, buttons or data. Chat and cheers are the place for them.
- No em dashes. Say "group", never "crew". Speak as "we" or "the AccountaBuild team".

## Asking for things

- Today shows one prompt at a time, through `usePromptSlot`.
- Every ask has a way past it. Invites have five seats, and none of them is a gate.

## Glass

Not in the app yet. When it arrives it is for things that float over content: the tab bar, the header buttons, sheets. Never cards or text. It needs iOS 26, so every glass surface must also look right as a solid one.

## The check

It counts font sizes, corners and hex colors that aren't tokens, per file, against `scripts/design-baseline.json`. Old files keep what they had. No file may gain one, and new files start at zero. After a cleanup, run `npm run design:baseline` to lock in the lower count.
