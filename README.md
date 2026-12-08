# Hot Rod — demo slice

An online hot rod game in the spirit of **Street Rod** (1989, California Dreams).
Players race each other and bots, buy and fit parts, and race for pink slips.

This repo is a **demo slice**: the three things most likely to kill the project,
built and tested. Not the whole game.

```
npm install
npm test        # 35 tests
npm run demo    # a full session in the terminal
npm run dev     # browser demo on http://localhost:5173
```

---

## What this demo proves

The three risks, in order of how likely they are to kill the project:

### 1. The race is deterministic

`src/sim/race.ts` runs at a fixed **72.8 Hz** — the original's timer rate — with
every random draw from a seeded PRNG. Same build plus same seed gives the same
result, on every machine, forever.

This is what makes the server authoritative and the ranking mean something. If
the sim drifts, every leaderboard and every pink slip is a lie.

Tested by: `the same seed gives the same result, every time`.

### 2. The economy cannot be farmed

Street Rod 3 shipped with two economy bugs that would have been catastrophic
with real players:

| Bug | What happened | Fix here |
|---|---|---|
| *A car's stock parts are worth more than the car* | The Corvette 1956 cost $1350 with $3205 of stock parts. Buy car, strip it, sell the parts: guaranteed profit. | `stockPartsValue(car) < car.price` for every car, asserted by the test suite. |
| *A car lost at pink slips leaves its parts behind* | The winner drove off in your car, you kept the engine, gearbox and wheels as free spares. **Losing was a reward.** | A pink slip transfers the car **and every part fitted to it**. |

Also fixed: a stock engine could be sold over and over, which is free money.

Tested by: `stripping a car and selling the parts cannot make a profit`,
`INVARIANT: a pink slip transfers the car and every part on it`,
`a stock engine cannot be sold over and over`.

### 3. The 1v1 loop works end to end

Buy a car from the classifieds, race the ladder, win money, spend it on parts,
race again, climb. Plus a bot opponent for the asynchronous 1v1 mode.

Tested by: `beating a rung advances the ladder`, and the whole demo script.

---

## Bugs this demo caught before they cost anything

These were all found by the tests, in one afternoon. Each would have been
expensive to find later.

| Bug | Consequence |
|---|---|
| `settlePinkSlips` **replaced** the winner's car instead of adding the taken one | The winner lost the car they raced with. The entire pink slip economy broken. |
| `carValue` counted a stripped car's parts twice | A stripped car was worth more than a complete one. Infinite money. |
| A car's value ignored its fitted upgrades | Stripping a tuned car *increased* net worth. |
| The ladder kept a **second copy** of the engine list | The Master Deluxe bot had no engine, so it never finished a race. |
| `speed * 3.6` converted km/h to m/s **backwards** | Races finished in about a second. |
| The over-rev check applied to automatic gearboxes | Cars reached their top speed at exactly the redline and blew the engine. Every race a DNF. |
| The first ladder rung was **faster than the cheapest car** | A new player could never win, never earn, never upgrade. The economy deadlocked on rung one. |
| The cheapest car cost more than the starting cash | $750 could not buy anything. The economy had no bottom rung. |

---

## Architecture

```
browser (canvas 2D, 320x200 pixel art)
   |  HTTP JSON, same origin
   v
node http server
   |-- economy  (pure functions, server authoritative)
   |-- sim      (deterministic, 72.8 Hz)
   `-- postgres (schema in db/schema.sql)
```

One language, TypeScript, on both sides. The simulation code is shared: the
client renders it, the server decides it.

### Why TypeScript and not Godot

Godot 4 + C# **cannot export to the web**: *"Projects written in C# using Godot 4
currently cannot be exported to the web platform."* That rules out itch.io and
browser play.

Godot with GDScript works, but the web build is tens of megabytes and the
System 24 / SR3 car models are 0.8-1.1M triangles each. The original game is
320x200 pixel art. The physics of the original are an arcade model:
`forward_speed`, `tan(steer) / wheelbase`, per-gear ratios. About 400 lines of
TypeScript, and the browser build is a few kilobytes.

### Why the simulation lives on the server

The client sends intent, never results:

- `POST /api/buy-car` — the server applies the rules
- `POST /api/fit` — the server checks the slot, the family and the make
- `POST /api/sell-offer` — **the server** rolls the offer, the client cannot
  push it up
- `POST /api/race-ladder` — **the server** picks the seed, so a client cannot
  choose a lucky one

### Why the async 1v1 mode comes first

Simultaneous multiplayer needs netcode, prediction and a much bigger server.
Async 1v1 needs neither: the server simulates both cars and decides. The
economy, which is the heart of Street Rod, works either way.

The ladder bots are a separate, cheaper thing. They are deterministic per rung.

---

## The layout

```
src/
  core/
    catalog.ts     parts and cars, prices tuned so the economy is safe
    rng.ts         seeded PRNG, no Math.random anywhere in the sim
  sim/
    race.ts        the deterministic race, 72.8 Hz
    ladder.ts      bot ladder
  economy/
    rules.ts       pure rules: buy, sell, fit, remove, pink slips
  server/
    routes.ts      the API
    index.ts       production API
    dev.ts         API + client on one port
  demo/
    headless.ts    a full session in the terminal
  tools/
    calibrate.ts   prints quarter mile times, used to set BASE_ACCEL
web/
  index.html       the browser client
  main.js
db/
  schema.sql       9 tables and a leaderboard view
test/
  economy.test.ts
  sim.test.ts
```

---

## The economy rules

Money is in integer cents everywhere, including the database. A float dollar
amount drifts, and in a game where players trade cars, drift becomes theft.

**The invariants**, all enforced by tests:

1. A car's stock parts cost less than the car.
2. Stripping a car and selling every part loses money.
3. A pink slip transfers the car and every part on it. Nothing duplicated,
   nothing left behind.
4. A sell offer is between 50% and 90% of paper price, never more.
5. A stripped car is worth 10% of paper price, plus whatever is still on it.
6. A car is worth its paper price plus the upgrades fitted over stock.
7. The cheapest car is affordable with the $750 a player starts with.
8. The first ladder rung is beatable by a stock entry car.

Rules 1, 2, 3 and 8 are the ones that keep the economy from being farmed.
Rules 7 and 8 are the ones that keep a new player from being stuck.

---

## Numbers

Quarter mile, best of 20 runs:

| Car | Stock | Tuned |
|---|---|---|
| 1938 Chevrolet Master Deluxe | 20.36 s | 17.12 s |
| 1932 Ford Coupe | 16.15 s | 14.37 s |
| 1957 Ford Fairlane 500 | 15.51 s | 13.85 s |
| 1956 Corvette | 15.67 s | 13.78 s |
| 1960 Corvette | 15.43 s | 13.57 s |

The ladder, from beatable to the King:

```
0 Big Mike    23.77 s   1938 Chevrolet Master Deluxe
1 Rusty       23.41 s   1938 Chevrolet Master Deluxe
2 Sal         18.04 s   1932 Ford Coupe
3 Duke        16.95 s   1932 Ford Coupe
4 Junior      16.07 s   1957 Ford Fairlane 500
5 The Kid     15.06 s   1957 Ford Fairlane 500
6 Red         14.73 s   1956 Corvette
7 Chainsaw    13.90 s   1956 Corvette
8 Moonbeam    12.62 s   1960 Corvette
9 The King    11.96 s   1960 Corvette
```

Rung 0 at 23.77 s against a stock entry car at 20.36 s: a new player wins on
their first race. That gap is deliberate.

---

## Costs

| Item | $/month |
|---|---|
| Fly.io `shared-cpu-1x` 1GB | $6.70 |
| Managed Postgres, Developer | $4.00 |
| Volume, 10GB | $1.50 |
| **Total** | **~$12.20** |

Region `gru` (Sao Paulo) for Latin America, which also hosts Managed Postgres.
itch.io for the client: free hosting, open revenue share 0-100%, default 10%.

GameLift is not worth considering. AWS's own example for a 1v1 card game at
10,000 peak CCU is **$3,237/month**.

---

## What is not built yet

- The database layer. The schema exists and has been applied, but the server
  keeps players in memory.
- Real-time multiplayer. Everything is HTTP request/response now.
- The full car and part catalog. Five cars, twenty parts.
- The garage as a physical place. The rules exist; the 3D-ish scene does not.
- Accounts. A `playerId` string stands in for authentication.
- The road races, the police, the jail and the calendar.

---

## Legal

**"Street Rod" is a trademark of MK Consultancy.** The 1989 game and
Street Rod 2 are still under copyright, released as freeware but not open
source. The original cars, music and graphics are not ours to ship.

Street Rod 3 is MIT and is an independent remake, not the original game. Its
car models are CC BY 4.0 from Sketchfab, credited in its `CREDITS.md`, and are
reusable with attribution. Check the trademarks on any 1950s car name before
printing it on a box: Studebaker, Packard and International Harvester were
real marques.
