# KKritters

A private, browser-based virtual pet game for a small group of friends. Adopt a pet (cat, dog, bunny, fox, panda or penguin), keep it fed and happy, dress it up, decorate your house, and play minigames to earn **Plinks**. Trading and friends come in a later phase.

The game name, items, currency and all art are original. The pets are real animals.

- **Frontend:** Vite + React + TypeScript (`client/`)
- **Backend:** Node + Express + TypeScript, SQLite via Prisma (`server/`)
- **Shared:** types, validation schemas and stat math used by both (`shared/`)

---

## Quick start (Windows / PowerShell)

You need **Node.js 20.19 or newer** (developed on Node 24). Check with `node --version`.

```powershell
cd C:\path\to\KKritters
npm install
npm run dev
```

Then open **http://localhost:5173**.

On first run, `npm run dev` automatically:

1. creates `server\.env` from `.env.example`
2. creates the SQLite database (`server\prisma\dev.db`) and applies migrations
3. creates a first invite code and **prints it in the console**, like this:

```
  Active invite codes:
    ABCD-EFGH   20 of 20 uses left  (first invite)
```

Click **Join here** on the login page and use that code. The first account created becomes the admin.

> If npm warns that install scripts are "not yet covered by allowScripts", that's fine: the four packages that need them (Prisma, better-sqlite3, esbuild) are already approved in `package.json`.

## Inviting friends

Registration requires an invite code.

```powershell
npm run invite -- --uses 10                 # new code, good for 10 signups
npm run invite -- --uses 1 --days 7 --note "for Sam"
npm run invite -- --list                    # show usable codes
```

You can share a link that pre-fills the code: `http://<your-address>/register?invite=ABCD-EFGH`

**Playing on other devices on your Wi-Fi:** run the production build (below) and have friends open `http://<your-PC's-IP>:3001`. Windows will ask to allow Node through the firewall the first time.

## Scripts

Run these from the project root.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev mode: API on :3001 plus the Vite client on :5173, both reload on save |
| `npm test` | Server test suite: economy, shop, pets, house, minigames, daily wheel, garage, mail, park, auth, data validation |
| `npm run typecheck` | Type-checks all three packages |
| `npm run build` | Production build (`client\dist` + `server\dist`) |
| `npm start` | Runs the production build on one port (default 3001) |
| `npm run invite -- ...` | Create or list invite codes (see above) |
| `npm run grant -- <user> <amount>` | Give (or with a negative number, take) Plinks, for testing |
| `npm run season` / `npm run season -- winter` / `npm run season -- auto` | Show the town's season, set it (spring, summer, autumn, winter), or go back to following the calendar. Players see it within a couple of minutes. |
| `npm run reset-password -- <user> [password]` | Give a player a new password (made up for you if you leave it out) and sign them out everywhere. Passwords are stored scrambled, so this is the only way to help someone who forgot theirs. |
| `npm run gen:art` | Create placeholder art and manifest entries for anything that has none |
| `npm run setup` | Just the setup steps from `npm run dev` (env file, migrations, invite) |

## Testing it by hand

1. `npm run dev`, register with the printed invite code.
2. **Adopt** a pet: pick an animal, a color and a name.
3. On the pet page, use **Feed / Play / Rest**. Each opens a picker with the items you own that fit. Your starter kit has 3 Carrot Puffs, a Bouncy Pebble and a Straw Nap Mat. Play and Rest have cooldowns.
4. **Shop**: go to **Town** and walk into a shop (see step 10), walk up to a shelf, and buy things. Your Plinks balance updates top right. Then check **Bag**.
5. **Decay:** stats drop over real time. To test without waiting, the pet page in dev mode has **Dev time travel** buttons (+1h / +6h / +24h). They age only *your* pets' timestamps (and your last Daily Spin, so +24h makes the wheel ready again). The buttons only exist in dev builds, and the server only allows them when `DEV_TOOLS=1`.
6. **Wardrobe:** buy a hat, shirt or shoes, then on the pet page press **Wardrobe**.
7. **House:** you start with a free Living Room. Press **Decorate**, then:
   - Drag furniture from the tray into the room, or on a phone, tap an item and then tap a spot.
   - Wall items (windows, paintings, clocks) go on the wall. Rugs lie under furniture.
   - Select an item to **Turn** it (or press **R**), or drag it out of the room to put it away.
   - Pick wallpaper and flooring from the dropdowns, then **Save room**.
   - Unlock more rooms (Bedroom, Kitchen, Garden) with Plinks. Your pets wander around whichever room you're viewing.
8. **Games:** Treat Match (match-3), Garden Dash (your pet runs; Space or tap to jump, tap again to double-jump) and Animal Trivia. Each pays Plinks up to a daily limit. For lots of Plinks while testing, use `npm run grant -- <you> 5000`.
9. **In the house (not decorating):** click a pet to see its stats and care buttons, or click furniture to use it. Pets walk over, then sit on sofas, chairs, cushions and stools, nap in beds, watch the fish bowl, and so on. The lamp and window curtains switch on and off. Using furniture has a per-pet cooldown.
10. **Town:** a map of streets running across (Main Street, Acorn Avenue, Home Lane) and down, with your home, the shops, the civic buildings and the Park gate. Your pet walks anywhere on it, like in the house: arrow keys (or **WASD**), the arrow pad on a phone, or tap where to go. Walk up to a door and press **Space** (or tap the yellow button) to go in; tapping a building walks there and goes in. Other players in town show up live. Leaving through the way-out door (or **Back outside**) puts you back on the street at the same door. If you have more than one pet, pick who goes out at the top right. Your pets still show in your house; the trip is just for getting places.
11. **Inside places:** the shops, the Garage and the Park are rooms you walk around in, drawn like your house. Walk with the arrow keys (or **WASD**), or tap or click where to go, and your pet walks around anything in the way. Walk up to something and press **Space** (or the yellow button) to use it. Tapping a shelf, a ride or a friend walks you there and opens it. The shopkeeper says hello when you walk up to the counter.
12. **Shops:** Treat Trail has a food shelf and a toy bin. Nook & Nettle has a furniture display (the sofa) and a wallpaper and floor sample rack. Thread & Thimble has a hat stand, a clothes rack and a shoe shelf. Each shelf opens the items in that group with their prices. Prices and balances still come from the server.
13. **Park:** through the gate on Home Lane. Your friends' pets hang out there. Walk up to one and press **Visit** to see their home. Visiting is look-only: nothing in their house can be moved or used, and visiting never changes their data. The sports field entrance is on the back fence.
14. **Mailbox:** send a note to a player by username, and read your inbox and sent notes. The nav shows an unread badge. Each player can send up to `mailPerHour` notes per hour. Notes with links, email addresses, phone numbers or blocked words are refused (see `social.json` below).
15. **Park chat:** in the Park, a chat box under the scene lets everyone talk live (Socket.io, same login cookie). New messages pop up as speech bubbles over the sender's pet. The server applies the same word/link/email/phone filter as mail, plus `chatMinGapSeconds` between messages and `chatPerMinute`. Only the last `chatHistorySize` messages are kept, in memory, so restarting the server clears the chat.
16. **Garage** (in Town): every ride stands in the showroom. Walk up to one to buy it with Plinks or take it out. Your ride waits at the curb outside the Garage. Walk up to it and press **E** (or **Get in**), then drive with **←/→**. It speeds up, coasts when you let go, and brakes if you press the other way. Press **E** again to get out, or drive up to a door and press **Space** to park right there and go in. It stays where you left it while the app is open. Other players see you sitting in your ride in the Park. Rides never appear inside a house.
17. **Sports** (the entrance on the Park's back fence): a pass-and-play penalty shootout for two people sharing a screen. A target sweeps across the goal: tap **Kick!** (or press Space) to shoot where it is. Shots in the shaded strips beside the posts beat the keeper; aim too far out and you hit the post or miss. Middle shots score only if the keeper dives the wrong way. Each team gets 5 kicks, then sudden death. It's just for fun and awards no Plinks.
18. **Daily Spin** (top card on the Games page): press **Spin!** and the wheel lands on a prize, either Plinks or an item that goes in your Bag. Then the button counts down to your next spin (`cooldownHours` after the last one). Open **Prizes and chances** to see the odds. To spin again without waiting, use **Dev time travel +24h** on a pet page.

**How the server keeps games fair:** every round starts on the server. Arcade scores are rejected if they arrive too fast or are impossibly high for the round's length. Trivia answers never leave the server; each answer is checked there. A round can only pay once, and each game has a daily cap that resets at midnight in `dailyResetTimezone`.

**Phones:** the bottom bar holds Pets, House, Town and Games. Mail and Bag are under **More**.

## Rebalancing the game (no code changes)

All game content and numbers live in `server\data\`. Edit, save, and the dev server restarts by itself. In production, restart the server.

| File | Controls |
| --- | --- |
| `game.json` | Game name, tagline, currency name, starting Plinks, starter kit, max pets, stat decay rates, cooldowns, purchase limits, daily reset timezone |
| `species.json` | The animals: name, description, a fun fact, and which coat colors they come in (`colorIds`) |
| `colors.json` | The color palette (`hex` = main color, `shade` = darker accent) |
| `items.json` | Every item: category, price and effects. Furniture has a `footprint` (width x depth in grid cells) and a `placement` (`floor`, `wall` or `rug`). Beds have `restEffects`. Wallpaper/flooring (`decor`) has a `surface`. Clothing has a `slot`. |
| `rooms.json` | Room types: grid size (`cols`, `floorRows`, `wallRows`). Which rooms a player has depends on their home. |
| `homes.json` | Homes sold at the Real Estate Office: `price`, street `art`, and `roomTypeIds` (the rooms it comes with, in tab order). `apartment` is the free starter home and must stay price 0. Moving packs all furniture back into the bag. |
| `minigames.json` | Each game's payout rules: `coinsPerPoint`, `maxCoinsPerRound`, `dailyCap`, plus anti-cheat limits (`minSeconds`, `maxPointsPerSecond`). Trivia: questions per round, seconds per question, Plinks per correct answer, perfect bonus. |
| `trivia.json` | The trivia question bank. `answer` is the index of the right choice. Choices are shuffled for each player. |
| `vehicles.json` | Garage rides: `name`, `description`, `price`, and `speed` (top speed in Town compared to walking: `3` = three times as fast, from 1 to 10). Set `"retired": true` to stop selling one; owners keep it. |
| `wheel.json` | The Daily Spin: `cooldownHours` between spins and the `prizes` in wheel order, clockwise from the top (2 to 12). Each prize has an `id`, a `weight` and either `"kind": "coins"` with an `amount`, or `"kind": "item"` with an `itemId` and `quantity`. A prize's chance is its weight divided by all the weights added up; the shipped weights add up to 100, so each one is a percent. Slices are drawn the same size whatever the odds, and the page lists each chance. |
| `social.json` | Mail and chat safety: `mailPerHour` (notes each player can send per hour), `chatMaxLength`, `chatPerMinute`, `chatMinGapSeconds`, `chatHistorySize`, `blockLinks`, `blockEmails`, `blockPhoneNumbers`, and `blockedWords`. |

**About the word filter:** `blockedWords` matches whole words, ignoring case, common plural/verb endings (`-s`, `-ed`, `-ing`...) and simple look-alike spellings (`0` for `o`, `$` for `s`...). The starter list is short on purpose. Add any words or phrases your group shouldn't see, slurs especially, and restart. No filter catches everything, so for a group with kids it helps to read the mail now and then. It's stored in the `MailMessage` table.

Rules the server checks at startup (it refuses to start, with a clear message, if one fails):

- Item ids must start with their category (`food.`, `toy.`, `furniture.`, `clothing.`) and be unique.
- Typos in field names are rejected (e.g. `"efects"`).
- References must exist (e.g. a starter-kit item or a wheel prize must be in `items.json`). Wheel prizes can't be retired items.

**Never delete an item players might own.** Set `"retired": true` instead. It disappears from the shop, but owned copies keep working. `"buyable": false` hides an item from the shop (for future prize-only items).

**How stats work:** each stat runs from 0 to 100, and higher is better (Hunger 100 = well fed). The server stores each pet's stats with a timestamp and works out current values from elapsed time, so no timers run. When hunger falls below `starvingThreshold`, health drains faster. Pets never die: at low stats they look sad or sick until cared for.

## Swapping in your own art

All art lives in **`client\public\assets\`**, and **`client\public\assets\sprites\manifest.json`** maps game ids to files:

```json
"species": {
  "cat": { "src": "species/cat.svg", "colorMode": "tint", "anchors": { "hat": { "x": 50, "y": 17, "width": 42 } } }
},
"items": {
  "food.moonberry": { "src": "items/food.moonberry.svg" },
  "clothing.acorn_cap": { "src": "items/clothing.acorn_cap.svg", "worn": "items/worn/clothing.acorn_cap.svg" },
  "decor.wall_polka": { "src": "items/decor.wall_polka.svg", "tile": "decor/decor.wall_polka.svg" }
},
"rooms": {
  "garden": { "wall": "rooms/garden-wall.svg", "floor": "rooms/garden-floor.svg", "wallFit": "full" }
},
"games": { "match3": { "tiles": ["games/treat-bone.svg", "..."] }, "runner": { "obstacles": ["..."], "coin": "..." },
           "sports": { "goal": "games/sports-goal.svg", "ball": "games/sports-ball.svg" } },
"vehicles": {
  "acorn-scooter": { "back": "vehicles/acorn-scooter-back.svg", "front": "vehicles/acorn-scooter-front.svg", "seat": { "x": 40, "y": 58, "width": 46 } }
},
"ui": { "store-treats": { "src": "ui/store-treats.svg" }, "park-tree": { "src": "ui/park-tree.svg" } }
```

- **Items:** drop in a new file (SVG or PNG) and point `src` at it.
- **Furniture in rooms:** the same `src` image is used. Floor furniture is drawn standing on its footprint and can rise one grid row above it. Wall art and rugs are stretched to fit their footprint exactly.
- **Seats and beds:** `perchY` sets where a pet's feet go when it sits or naps on the furniture, as a fraction of the footprint's depth from the back (`0.8` = near the front edge, the default for seats; `0.6` is the default for beds). Tweak it if a pet floats above or sinks into your art. `"toggle": { "on": "Turn the lamp off", "off": "Turn the lamp on" }` lets players switch an item on and off (the two strings are the button labels). The art shows the "on" state through parts with classes like `kk-light` or `kk-curtain-l`/`kk-curtain-r`.
- **Vehicles:** each ride has two layers. `back` is drawn behind the pet and `front` (the bodywork) in front, so the pet looks like it's sitting inside. `seat` is where the pet's feet go (`x`, `y` in % of the picture) and how wide the pet is (`width`, % of the picture's width). The art is 3:2 (240x160 for the placeholders). Rides face right, and they're flipped when driving left.
- **Inside places:** each place's walls and floor are its `place-*` entry under `rooms` (the shops reuse wallpaper and floor tiles). Shelves, counters and the way-out door are the `place-*` entries under `ui`, drawn like furniture: a floor piece `w` cells wide is drawn `w` wide and one row taller than its footprint, sitting on its bottom edge. Wall pieces fill their spot exactly. A place can also show real furniture items as display pieces. The layouts (what goes where, which shelf sells what) are in `client/src/town/places.ts`.
- **Town map:** the `town-*` entries under `ui` (homes, civic buildings, scenery) and the shops' `store-*` pictures are drawn front-on and stand with their bottom edge on their street's sidewalk, door in the middle. Where each one goes is in `client/src/town/map.ts`. Roads, sidewalks and grass are drawn with CSS.
- **Rooms:** walls and floors are drawn straight-on, with narrow angled side walls and floor strips added at each edge to give the room depth. These use the same wallpaper and flooring, and nothing can be placed on them, so the grid stays a simple rectangle.
- **Clothing:** `worn` is the picture drawn on the pet. All six animals share one body layout, so one worn picture fits every species.
- **Wallpaper/flooring:** `tile` is a small repeating pattern, drawn one grid cell per tile.
- **Rooms:** `wall` and `floor` are the default look before any wallpaper or flooring is applied. `"wallFit": "full"` stretches the wall image to the full wall height (for skies and fences).
- **Animals, `"colorMode": "tint"`:** one SVG recolored live. In your SVG, use `style="fill:var(--pet-main)"` for the coat and `var(--pet-shade)` for shading. Gradients with `id`s are fine; the game gives each copy its own ids.
- **Animals, `"colorMode": "variants"`:** one image per color, e.g. `"variants": { "ginger": "species/cat-ginger.png" }`. Colors without a variant fall back to `src`.
- `anchors` set where the hat, shirt and shoes sit on each animal: the center point and width, in % of the picture. Adjust these if your art has a different shape.

After adding new items or species to the data files, run `npm run gen:art`. It creates placeholders and manifest entries only for what's missing. It never overwrites your files or entries.

## Project layout

```
client/            React app
  public/assets/   all art + sprites/manifest.json
  src/api/         API client + data hooks
  src/art/         <PetAvatar> (with outfits), <ItemIcon>, manifest loading
  src/house/       room renderer (furniture, wallpaper, wandering pets)
  src/town/        the town map (map.ts), where you were (memory.ts) and the insides of its places (places.ts)
  src/games/       match3/, runner/ (canvas) and trivia/
  src/pages/       one file per screen
  src/styles/      tokens.css (colors, sizes) + global.css
server/
  data/            editable game balance (JSON)
  prisma/          database schema + migrations
  src/services/    game rules: wallet, inventory, shop, pets, wardrobe, house, minigames, wheel, vehicles, park, mail
  src/lib/         clock, errors, the mail word filter (textFilter.ts)
  dev.mjs          dev-mode watcher that restarts the API when src/ or data/ really changes
  src/auth/        sessions, invite codes, login/register
  test/            Vitest tests
shared/src/        schemas, API types, stat math, room layout rules (used by both sides)
scripts/           setup + placeholder art generator
```

**Server-authoritative economy:** the browser only says what the player wants to do ("buy 2 of item X", "feed item Y to pet Z"). Prices, effects, stat values and balances always come from the server. Every coin change goes through `server\src\services\wallet.ts` and is recorded in a ledger table.

## Deploying to a small host

The production build is **one Node process plus one SQLite file**, so it needs a host with a persistent disk, such as a small VPS or a container host with a volume. Serverless hosts won't work.

```powershell
npm install
npm run build
npm start          # applies migrations, then serves site + API on PORT (default 3001)
```

Production settings for `server\.env`:

```
DATABASE_URL="file:./prisma/prod.db"   # or an absolute path on your persistent disk
PORT=3001
COOKIE_SECURE=true      # when served over HTTPS (it should be)
TRUST_PROXY=1           # when behind nginx/Caddy/a platform proxy
DEV_TOOLS=0
```

Put it behind HTTPS (e.g. Caddy or your host's built-in TLS). **Back up** by stopping the server and copying the `.db` file.

### With Docker

The `Dockerfile` builds the whole site into one image. The database lives in `/data` inside the container, so always mount a volume there (otherwise it's wiped on every redeploy).

```powershell
docker compose up -d --build        # uses docker-compose.yml: port 3001, volume kkritters-data
docker compose logs kkritters       # the first invite code is printed here on first start
```

Or without compose:

```powershell
docker build -t kkritters .
docker run -d --name kkritters -p 3001:3001 -v kkritters-data:/data kkritters
```

The image defaults to `COOKIE_SECURE=true` and `TRUST_PROXY=1`, which is right behind an HTTPS proxy. To try it over plain `http://` on your Wi-Fi, pass `-e COOKIE_SECURE=false -e TRUST_PROXY=0` (or uncomment those lines in `docker-compose.yml`). Your proxy must pass websockets through on `/socket.io` for Park chat to work (Caddy does this by default; nginx needs the `Upgrade`/`Connection` headers).

Admin commands run inside the container:

```powershell
docker exec kkritters node dist/create-invite.js --uses 10 --note "for Sam"
docker exec kkritters node dist/create-invite.js --list
docker exec kkritters node dist/grant-coins.js sam 500
docker exec kkritters node dist/set-season.js winter
docker exec kkritters node dist/reset-password.js sam
```

**Back up** with `docker stop kkritters`, then copy `kkritters.db` out of the volume (`docker cp kkritters:/data/kkritters.db .`), then `docker start kkritters`. Editing `server\data\*.json` means rebuilding the image.

## Troubleshooting

- **Port already in use:** something else is on 3001 or 5173. Close it, or change `PORT` in `server\.env`. If you change it, also update the proxy target in `client\vite.config.ts`.
- **Start over with an empty database:** stop the server, delete `server\prisma\dev.db`, run `npm run dev` again.
- **"There's a problem in server/data/":** the message says which file and field. Fix it and save.
