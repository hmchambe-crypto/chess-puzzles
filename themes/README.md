# Themes

Everything the app can look like lives in this folder. There are three kinds:

| Kind | Where | What it is |
|------|-------|------------|
| Piece set | `pieces/<id>/` | A folder of 12 SVG images |
| Board | `boards/<id>.json` | Square colors (or a picture) |
| App style | `styles/<id>.json` | Colors for the rest of the app |

`themes.json` is the list the app reads. **A theme only shows up in Settings once it has a line in `themes.json`.**

## Add a piece set

1. Make a folder `pieces/<id>/`, for example `pieces/wooden/`.
2. Put 12 SVG files in it, named exactly:
   `wK.svg wQ.svg wR.svg wB.svg wN.svg wP.svg bK.svg bQ.svg bR.svg bB.svg bN.svg bP.svg`
   (`w`/`b` = white/black, `K Q R B N P` = king, queen, rook, bishop, knight, pawn).
   Square images look best. Give each SVG a `viewBox` so it scales cleanly.
3. Add a line to the `pieces` list in `themes.json`:
   ```json
   { "id": "wooden", "name": "Wooden", "credit": "Your name" }
   ```

   Pictures don't have to be SVG: add `"ext": "webp"` (or `"png"`) for another format.

   Black pieces get a pale outline on boards that glow. If yours already stand out on dark squares, add `"lit": true` to leave it off.

   For pieces drawn standing up, like `night3d`, also add
   `"standing": { "size": 1.52, "baseY": 0.8 }`. `size` is the width of the picture in
   board squares, and `baseY` is how far down the picture the middle of the foot is (0 to 1).
   When the 3D board is turned, such pieces keep showing their front, unless the set has
   `"turns": true` and pictures from every side in `turns/`, made by `scripts/pieces3d/render.mjs`.
   A set whose pieces don't look the same from as many sides as the usual ones can say so:
   `"turns": { "frames": 24, "step": 15, "cols": 8 }` means 24 views of every piece, pawns too, 15 degrees apart.
   The sun lights a set up if it has pictures without direct light in `sun/`, made by
   `scripts/pieces3d/sun.mjs`, and `"sun"` with the colors of the two sides (red, green, blue, from 0 to 1).
   Other sets only cast shadows.
   Add `"own": true` to `"sun"` for pieces with several colors, like `farm3d`: the two colors then only say how strongly
   the sun lights each side. Pieces that aren't shaped like the usual ones also need `"shapes"`, with `tall`: the height of
   each piece in squares. Their shadow pictures are in the set's own `sun/` folder (`facing-K.webp`, `outline-K.webp`, ...),
   and `"heights"` in `"standing"` says how high up each piece a touch still counts.

   Pieces that float, like `ships3d`, can't use the usual shadows, which start at the foot. Give such a set
   `"hover": { "height": 0.32, "radius": { "K": 0.4, "Q": 0.38, "R": 0.33, "B": 0.32, "N": 0.33, "P": 0.27 } }`
   (in board squares) and each piece casts a round shadow that lies apart from it instead.

## Add a board

1. Make `boards/<id>.json`:
   ```json
   {
     "name": "Mint",
     "light": "#e8f5e9",
     "dark": "#66bb6a",
     "lastMove": "rgba(255, 235, 59, 0.45)",
     "selected": "rgba(20, 85, 30, 0.5)"
   }
   ```
   `lastMove` and `selected` are optional. To use a picture instead of flat colors,
   add `"image": "mint.jpg"` and put the picture in the `boards/` folder. It should
   be a square image of a whole 8×8 board with a1 dark, in the bottom-left corner.
   `light` and `dark` are still used for the coordinate letters. An optional `"frame"`
   color (like `"#6b4a2b"`) sets the rim of the 3D board. `"island": true` makes the 3D board float, with earth hanging under it. An optional
   `"glow": { "white": "#38b6ff", "black": "#ff9a1f", "check": "#ff2e7e" }` makes each side's moves light up.
2. Add a line to the `boards` list in `themes.json`:
   ```json
   { "id": "mint", "name": "Mint" }
   ```

## Add an app style

1. Make `styles/<id>.json` with these colors:
   ```json
   {
     "name": "Forest",
     "background": "#14201a",
     "surface": "#1e2e25",
     "text": "#e9f2ec",
     "muted": "#93a89a",
     "accent": "#5fbf7f",
     "good": "#4a9be8",
     "bad": "#f0a030"
   }
   ```
   Make `good` and `bad` easy to tell apart for colorblind players: blue and orange work, green and red don't.
   Colors have to be written like `#5fbf7f`. Text on them turns white or near black by itself.
   Add `"stars": true` for a drifting starry background. For a live one, also add
   `"sky": "orion"` (or `"milkyway"`, `"starflight"`, `"planet"`, `"moon"`): they're drawn by `js/sky.js`.
   An optional `"picture": "orion.webp"`, in the `styles/` folder, is shown in Settings.
2. Add a line to the `styles` list in `themes.json`.

## Licenses

Only add artwork you made yourself or that has a license allowing reuse, and
put the author and license in the `credit` field and in `CREDITS.md`.
