# VISITORS

**Set out bait tonight. See which creatures visited while you were away.**

Devvit package name: **`visitors-game`**

VISITORS is the retention-focused app: away-events only resolve when you return. Visits are a deterministic function of elapsed time, bait, and streak (no per-user cron). Collection, migration tracking, and sequential reveal cards drive the "check back tomorrow" loop.

The expanded game is a **Phaser garden playground** (place bait, photograph visitors, pet them). Splash and shell chrome stay **DOM + CSS** for a light feed card and storybook UI around play.

## Play loop

1. Open the post: if enough time has passed, **new visitors** are computed on `/api/init`.
2. **Reveal** cards flip in one-by-one (rarity sparkle for rares / migratory).
3. Expand into **Play**: bait piles, photo critters, pet them so they pose.
4. Browse **Field guide**, track **migratory** holders by real `u/` names, share streak or rare flex to the post comments.
5. Streak and bait quality improve rare rolls. Come back after hours for more rolls.

## Stack

| Layer | Tech |
|-------|------|
| Client | Phaser 4 garden play, DOM shell/splash, SVG creature art, Web Audio |
| Server | Hono, Redis user garden state, `reddit.submitComment` share |
| Shared | Visit algorithm, roster, bait options |

## Setup

```bash
cd apps/visitors
npm install
npx devvit login
```

Node **>= 22.2** required.

## Develop and deploy

```bash
npm run type-check
npm run build
npx tsx tools/test-visits.ts    # if present
npm run dev
npx devvit upload
# or npm run deploy
```

## Project layout

```
src/
  client/
    splash.html / splash.ts / splash.css   # feed card
    game.html / game.ts / game.css         # shell tabs + field guide
    gardenPlay.ts / scenes/Garden.ts       # Phaser garden play
    creatures.ts                           # SVG art + reveal helpers
  server/
    core/                                  # redis, post
    routes/                                # api, menu, triggers
  shared/
    visit-algo.ts, constants.ts, types.ts, api.ts
public/assets/                             # garden bg, logo, creatures sheet
```

## Key design choices

- **Lazy visits:** computed on next open from `(userId, lastVisitTs, baitId)` so results are idempotent
- **Min away time** prevents farm-refresh abuse
- **Migratory** one-of-ones move between gardens; journey UI shows real `u/{holder}` for social envy
- **Play-first expand:** default tab is Play; Field guide unlocks after first photos or collection
- **Feed-native share:** `POST /api/share` posts a comment when `postId` exists; clipboard is fallback only
- **Skip to morning** stays hidden unless `?demo=1`

## Tests

```bash
npx tsx tools/test-visits.ts
npm run type-check
npm run lint
```

## Spec

[../../specs/VISITORS-SPEC.md](../../specs/VISITORS-SPEC.md)

## Commands

| Script | Description |
|--------|-------------|
| `npm run build` | Vite build |
| `npm run type-check` | TypeScript |
| `npm run dev` | Playtest |
| `npm run deploy` | Type-check + lint + upload |
| `npm run launch` | Deploy + publish |
| `npm run login` | Devvit CLI login |

## License

BSD-3-Clause. Scaffolded from the official Devvit Phaser template.
