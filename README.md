# VISITORS

**Leave bait. Walk away. Come back to a garden that filled while you slept.**

VISITORS is a retention game built for Reddit. Creatures only arrive when you are offline. Your garden becomes a daily ritual: set bait tonight, open the post tomorrow, and watch who showed up.

## Why it hits

- **Away-time is the engine.** Visits resolve when you return, not while you stare at the screen. That is a real reason to leave and come back.
- **Every garden is personal.** Bait choice, streak, and timing shape the roster. Friends run different gardens on the same day.
- **Rares move between people.** Migratory creatures hop across real `u/` gardens. Envy is the social loop.
- **Play when you want juice.** Expand into a Phaser garden: place bait, pet visitors, snap stills for points and nightly challenges.
- **Share into the post.** Flex a rare or a streak straight into Reddit comments.

## The loop

1. Open the post and flip reveal cards for overnight visitors.
2. Expand into **Play**. Drop bait. Photograph glowing creatures. Pet them into pose.
3. Chase tonight's challenge (for example, two rare photos).
4. Check migration: who holds the rare you want next.
5. Come back after hours. Streak stacks. Odds improve. The garden remembers.

## Built with

| Layer | Tech |
|-------|------|
| Garden play | Phaser 4 scenes, particles, camera juice |
| Feed shell | Lightweight splash + DOM storybook chrome |
| Server | Hono, Redis garden state, comment share |
| Social | Real Reddit usernames as holders and visit targets |

## Run it

```bash
npm install
npx devvit login
npm run type-check
npm run build
npm run dev
npx devvit upload
```

Node **>= 22.2**.

## Commands

| Command | What it does |
|---------|----------------|
| `npm run build` | Production client + server bundles |
| `npm run type-check` | Full TypeScript project build |
| `npm run dev` | Devvit playtest |
| `npm run deploy` | Type-check, lint, upload |
| `npm run launch` | Deploy then publish |

## License

BSD-3-Clause.
