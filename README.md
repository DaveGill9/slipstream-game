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

1. The first run installs dependencies. Every run rebuilds the game if anything in `src/`, `server/`, `assets/`, `index.html` or `package.json` changed, starts the game server (on port 8080, or the next free port) and opens a temporary `https://….trycloudflare.com` link. Once the link responds it is printed and opened in your browser. If it cannot be reached within 90 seconds, the script stops; run it again for a fresh link.
2. Choose **RACE WITH FRIENDS**, enter your driver name, then **CREATE A ROOM**.
3. Use **COPY INVITE LINK** and send it to your friends. They only need a browser.
4. Everyone selects **READY UP**, then the host selects **START RACE**.

Keep the terminal running and the computer awake while playing (on a Mac it is kept from idle sleep automatically). **Ctrl+C** stops hosting. Each restart creates a new link, so send fresh invites afterwards. Both the game page and the race connection come from your computer through that link, so everyone plays the same build.

Quick Tunnels are temporary playtesting links, not permanent hosting. If a coworker can't load the link, their company network may block `trycloudflare.com`; try a phone hotspot or home network to confirm. To use a tunnel client installed elsewhere, set `CLOUDFLARED_PATH`. To send players to a separately hosted copy of the game page, set `PUBLIC_GAME_URL` (it must match this build).

## Racing

W / arrow up accelerates, S / arrow down brakes and reverses, A / D or arrows steer, Space drifts (hold it while steering to charge a drift boost), R resets, Escape opens the menu. Controls are also on the in-game Driving School board. F2 opens the engineering overlay; click minus / plus to tune handling.

- **Reset:** R moves a kart 100 world pixels back along the circuit and holds it for 1.5 seconds while the race continues, without awarding checkpoints. Bots recover the same way. Recovering karts are ghosted during the hold, then ignore kart contact for a second.
- **Laps and timing:** a lap needs every ordered checkpoint and a forward crossing of the finish line. Current, last and best laps show during the race; best lap and race records are kept in that browser's local storage (editing physics in F2 makes the session ineligible until reload).
- **Drafting:** following within 24–130 pixels, inside another kart's wake and within 20 degrees of its heading gives up to 20% more acceleration. It does not stack or raise top speed.
- **Online rooms:** the host picks the track, laps (1–10), difficulty and format (free play or a 3 / 5 race cup). Online races continue while menus are open or the tab is in the background. Once the first racer finishes, the others get 45 seconds before the podium; unfinished racers are marked DNF. Races have a ten-minute maximum.
- **Reconnects:** a dropped connection clears the throttle and allows 30 seconds to reclaim the same seat; the browser retries by itself. If the server stops, the room is lost: run `npm start` again and create a new room. Don't share the reconnect token kept in the tab's session storage.

## Development

```sh
npm ci
npm run dev        # solo game in Vite
npm run check      # tests, type-check and build (GitHub Actions runs this on pushes to main)
```

For a local multiplayer server without the tunnel: `npm run build`, then `npm run multiplayer`, and open `http://localhost:8080/`. On another machine on the same network, use the host's LAN IP. The server serves only `dist/` and accepts WebSockets at `/race`. Invite links from a `localhost` page are refused, since nobody else could open them.

- `src/simulation.ts`: physics, bot inputs, recovery, checkpoints and race state, independent of Phaser.
- `src/main.ts`: rendering, keyboard input, menus and the online client. `src/hud.ts`, `src/menu.ts`, `src/podium.ts`: the HTML HUD, menus and podium.
- `src/network.ts`: WebSocket client and lobby. `server/`: the authoritative room server. `scripts/start-online.mjs`: what `npm start` runs.

## Track editing

Tracks live in `assets/tracks/`. Foundry (`foundry.json`) is a Tiled map: edit the **Racing line** polyline's points, the **Timing** start point (keep it on the horizontal southern straight), the **Grandstands** rectangles and the **Scenery** rectangles (their class names the decoration, such as `factory`, `containers` or `heaps`); map properties set road width and world bounds. Overpass and Valencia Streets are plain JSON lists of centreline points, with their decorations listed under `scenery`. Keep grandstands and decorations clear of the walls; `npm test` checks it. `src/track.ts` derives the road, walls, checkpoints, bot route and grid from each file, so nothing else needs updating. Start straights must run left to right.

## Online implementation

The server runs the shared physics at 60 Hz, broadcasts snapshots at about 20 Hz (values rounded to keep them small) and accepts validated controls every client physics step. Each client logs its sequenced inputs; when a snapshot arrives it applies the server state, then replays the inputs the server has not acknowledged yet (up to 20 steps), so your own kart doesn't rubber-band with latency. Corrections are drawn as an offset that fades over about 150 ms. The server is authoritative over movement, collisions, checkpoints, penalties and finish order; client lap claims and positions are never accepted. The wire protocol is in `server/rooms.mjs`, `server/index.mjs` and `src/network.ts`.
