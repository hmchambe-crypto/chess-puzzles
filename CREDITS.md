# Credits

- **Puzzles:** [Lichess puzzle database](https://database.lichess.org/#puzzles), released under CC0 (public domain).
- **Opening book** (`openings/openings.json`): the names come from [Lichess's table of chess openings](https://github.com/lichess-org/chess-openings), released under CC0 (public domain), via the `chess-openings-graph` package (MIT). Built by `scripts/build_openings.mjs`.
- **Master games** (`openings/masters.json`): move counts and results worked out from the [Lichess broadcast database](https://database.lichess.org/#broadcasts), tournament games relayed on Lichess, released under the [Creative Commons Attribution-ShareAlike 4.0 license](https://creativecommons.org/licenses/by-sa/4.0/). The file is shared under the same license. Built by `scripts/build_masters.mjs`.
- **Move rules:** [chess.js](https://github.com/jhlywa/chess.js) by Jeff Hlywa, BSD-2-Clause license (see `js/vendor/chess.js-LICENSE.txt`).
- **Analysis engine** (`js/vendor/stockfish-19-lite-single.*`): [Stockfish](https://github.com/official-stockfish/Stockfish) by the Stockfish developers, in the unmodified [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19.0.2 build by Nathan Rugg and Chess.com, GPLv3 (see `js/vendor/stockfish-LICENSE.txt`). Source: https://github.com/nmrugg/stockfish.js/tree/v19.0.2
- **Accounts and online games:** [supabase-js](https://github.com/supabase/supabase-js), MIT license (see `js/vendor/supabase.js-LICENSE.txt`).
- **Cburnett pieces** (`themes/pieces/cburnett/`): by [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett), GPLv2 or later, taken from [Lichess](https://github.com/lichess-org/lila) (via the `@lichess-org/chessground` package). A `viewBox` was added to each file so it scales.
- **3D pieces** (`themes/pieces/staunton3d/`, `themes/pieces/night3d/`, `themes/pieces/ships3d/`) **and sounds:** made for this project. The pieces are drawn by `scripts/pieces3d/` with [three.js](https://threejs.org) (MIT).
- **Farm pieces and board** (`themes/pieces/farm3d/`, `themes/boards/farm.webp`): made for this project, drawn by `scripts/pieces3d/farm.js` and `scripts/farm/board.mjs`. The farmer and his wife are original figures that nod to Grant Wood's painting *American Gothic*.
- **Video files:** packed with [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) by Vanilagy, MIT license (see `js/vendor/mp4-muxer-LICENSE.txt`).
- **Caption font in videos** (`fonts/archivo-wide.woff2`): [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type, SIL Open Font License 1.1 (see `fonts/archivo-LICENSE.txt`), cut down to its widest, heaviest style.
- **Music in videos:** made for this project, in code.
- **Constellation pieces** (`themes/pieces/constellation/`): made for this project, drawn by `scripts/constellation/draw.mjs`.
- **The Moon** (`themes/skies/`, `themes/styles/moon.webp`): NASA's Scientific Visualization Studio, [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720), from Lunar Reconnaissance Orbiter data. Turned into pictures of the near side by `scripts/moon/bake.py`.
- **The flying saucer and the asteroid** (`themes/effects/ufo.webp`, `rock.webp`): made for this project, drawn by `scripts/ufo/bake.py` and `rock.py`.
- **App icon:** made for this project, drawn by `scripts/icon/render.mjs`.
- **Board colors and app styles:** made for this project.
- **Desktop app** (`desktop/`): built with [Electron](https://www.electronjs.org/), MIT license, and packaged with [electron-builder](https://www.electron.build/), MIT license.
