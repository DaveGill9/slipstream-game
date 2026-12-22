# Slipstream

Overhead pixel-art kart racer for the browser. Race up to nine bots in solo practice, or host an online room for up to ten friends who join with just a link. Phaser + TypeScript render the game; a separate Matter.js simulation runs at a fixed 60 Hz and is shared by the browser and the game server.

## Requirements

- Node.js 22.12 or newer.
- Cloudflare's tunnel client for online hosting. On a Mac: `brew install cloudflared`. On Windows it is downloaded automatically to `.tools/` on first launch. No Cloudflare account, router port forwarding or firewall change is needed.

## Host an online race

From a terminal in the project folder (the IDE terminal is fine):

```sh
npm start
```

1. The first run installs dependencies. Every run rebuilds the game if anything in `src/`, `server/`, `assets/`, `index.html` or `package.json` changed, starts the game server (on port 8080, or the next free port) and opens a temporary `https://….trycloudflare.com` link. Once the link responds it is printed (it is not opened for you); it leads to the main menu. If it cannot be reached within 90 seconds, the script stops; run it again for a fresh link.
2. Open the link, choose **MULTIPLAYER**, then **CREATE ROOM**. Type your driver name, set up your car, then **CREATE ROOM** again.
3. In the race lobby, use **COPY CODE** and send your friends the code along with the game link from step 1. They only need a browser: they open the link, choose **MULTIPLAYER**, type the code and select **JOIN**. (Adding `?room=CODE` to the link takes them straight to the car screen.)
4. Pick the track and race settings, everyone selects **READY UP**, then the host selects **START RACE**.

Keep the terminal running and the computer awake while playing (on a Mac it is kept from idle sleep automatically). **Ctrl+C** stops hosting. Each restart creates a new link, so send the new link and a new room code afterwards. Both the game page and the race connection come from your computer through that link, so everyone plays the same build.

Quick Tunnels are temporary playtesting links, not permanent hosting. If a coworker can't load the link, their company network may block `trycloudflare.com`; try a phone hotspot or home network to confirm. To use a tunnel client installed elsewhere, set `CLOUDFLARED_PATH`. To send players to a separately hosted copy of the game page, set `PUBLIC_GAME_URL` (it must match this build).

## Menus

The game opens on the main page: **SINGLEPLAYER**, **MULTIPLAYER** and **SETTINGS**. Both ways into a race go through the same two screens:

1. **Your car:** a preview on the left and a selector for each part on the right: colour, trim (the stripes, and the rear wing on winged bodies), body and stripes. Swipe a selector, click its arrows, or use the arrow keys. The car is saved in the browser. Multiplayer also needs a driver name here.
2. **Track select / race lobby:** a carousel of circuit maps (swipe, click the arrows or a neighbour, or Left / Right), with the race settings under it. Solo: laps, bots, bot skill, guardrails, view and gearbox. Online, the host picks the track, laps, guardrails and format; everyone picks their own view and gearbox, and can change car from the lobby. The view starts as **KART-UP** (the camera turns so you always drive up the screen); **FIXED** keeps the map still. Guardrails put rails at the road edge that turn you back; the car drives the same with or without them.

Multiplayer starts with a choice: **CREATE ROOM**, or type a room code and **JOIN**. Keyboard everywhere: Up / Down move between rows, Left / Right change the row in focus, Enter picks, Escape goes back.

## Racing

W / arrow up accelerates, S / arrow down brakes and reverses, A / D or arrows steer, Space drifts (hold it while steering to charge a drift boost), R resets, Escape opens the menu. Controls are also listed under **SETTINGS**. F2 opens the engineering overlay; click minus / plus to tune handling.

- **Reset:** R moves a kart 100 world pixels back along the circuit and holds it for 1.5 seconds while the race continues, without awarding checkpoints. Bots recover the same way. Recovering karts are ghosted during the hold, then ignore kart contact for a second.
- **Laps and timing:** a lap needs every ordered checkpoint and a forward crossing of the finish line, including the runoff on either side. Current, last and best laps show during the race; best lap and race records are kept in that browser's local storage (editing physics in F2 makes the session ineligible until reload).
- **Drafting:** following within 24–130 pixels, inside another kart's wake and within 20 degrees of its heading gives up to 20% more acceleration. It does not stack or raise top speed.
- **Online rooms:** the host picks the track, laps (1–10), guardrails and format (free play or a 3 / 5 race cup). Each racer drives the car they set up; two racers may pick the same colour. Online races continue while menus are open or the tab is in the background. Finishers can keep driving through other karts. T toggles spectating, and A / D switch drivers. Once the first racer finishes, the others get 45 seconds before the podium; unfinished racers are marked DNF. Races have a ten-minute maximum.
- **Reconnects:** a dropped connection clears the throttle and allows 30 seconds to reclaim the same seat; the browser retries by itself. If the server stops, the room is lost: run `npm start` again and create a new room. Don't share the reconnect token kept in the tab's session storage.

## Development

```sh
npm ci
npm run dev        # solo game in Vite
npm run check      # tests, type-check and build (GitHub Actions runs this on pushes to main)
```

For a local multiplayer server without the tunnel: `npm run build`, then `npm run multiplayer`, and open `http://localhost:8080/`. On another machine on the same network, use the host's LAN IP. The server serves only `dist/` and accepts WebSockets at `/race`.

- `src/simulation.ts`: physics, bot inputs, recovery, checkpoints and race state, independent of Phaser.
- `src/main.ts`: rendering, keyboard input, the menu flow and the online client. `src/hud.ts`, `src/podium.ts`: the HTML HUD and podium. `src/menu.ts`: the pixel-style menu parts (boards, buttons, selectors, keyboard). `src/garage.ts`: the car screen. `src/lobby.ts`: the track carousel and the online race lobby. `src/trackMap.ts`: the carousel's pixel circuit maps. `src/cars.ts`: car choices, shared with the server.
- `src/network.ts`: WebSocket client. `server/`: the authoritative room server. `scripts/start-online.mjs`: what `npm start` runs.

## Track editing

Tracks live in `assets/tracks/`. Foundry (`foundry.json`) is a Tiled map: edit the **Racing line** polyline's points, the **Timing** start point (keep it on the horizontal southern straight), the **Grandstands** rectangles and the **Scenery** rectangles (their class names the decoration, such as `factory`, `containers` or `heaps`); map properties set road width and world bounds. Overpass and Valencia Streets are plain JSON lists of centreline points, with their decorations listed under `scenery`. Valencia's city is under `city`: side streets (`lanes`), `districts`, `landmarks`, the `sea` and where `palms` grow; the buildings fill in by themselves. Keep grandstands and decorations clear of the walls; `npm test` checks it. `src/track.ts` derives the road, walls, checkpoints, bot route and grid from each file, so nothing else needs updating. Start straights must run left to right.

## Online implementation

The server runs shared physics at 60 Hz and broadcasts snapshots at about 20 Hz. The client applies controls immediately and schedules them for the same physics tick on the server. On each snapshot it replays to its current predicted tick, blending visible corrections over about 150 ms. The server decides collisions, checkpoints, penalties and finish order. Remote cars use a 125 ms interpolation buffer and blend toward their predicted positions near contact. The flyover runs on a local clock synchronized to the room countdown.

Add `?perf=1` to the game URL (or `&perf=1` after a `?room=` code) for online FPS, timing jitter, maximum server and arrival gaps, and maximum local correction in world pixels. Set `RACE_PERF=1` on the server to log the longest broadcast gap and event-loop delay every ten seconds during play.
