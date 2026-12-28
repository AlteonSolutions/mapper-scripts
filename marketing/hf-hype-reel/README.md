# Hey Fundraiser! 360° Analytics – hype reel

An 82-second, silent 1920×1080 marketing reel for the HF cloud deck. It covers the
hook, the deck's highlights, the Interactive Donor Map, the two workbooks, how it
works and the end card. Everything on screen is the **sample client**
("Synthetic Theatre Co") from the synthetic test export, not a real client.

This is marketing material. Nothing here is served by Pages or used by the pipeline.

## Render it

Needs Node with Playwright (and its Chromium) and ffmpeg.

```bash
STYLE=3 node shoot.js 30
ffmpeg -framerate 30 -i frames/f%04d.png -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -movflags +faststart "HF 360 Analytics Reel.mp4"
```

`node shoot.js 30 20.0,47.0` writes stills at those times (`frames/t20.png` …),
which is how to check a change without rendering all 2,457 frames.

## How it is built

`reel.html` is a deterministic animation: `render(T)` draws the frame at T seconds,
and nothing depends on wall-clock time. The timeline is at the top of the script:

- `SC`: the start and end of each scene: A hook, B "yours", C the deck,
  M map, D Money Map, E modeling, H how it works, F end card.
- `WIPES`: the magenta and tan band wipes between scenes.
- `SLIDES`: the five highlights, with the page image, the region the
  brackets go around, the call-out number and its two lines.
- `PRE`: extra time on a slide before its call-out. The donor journey (FY23)
  uses it to fade FY21 → FY22 → FY23 first.
- `C_INTRO`, `C_L`, `C_TRAVEL`, `C_DIVE`: the overview, the time per
  highlight, a hop, and the slower first dive.

Every figure is taken from the sample deck or computed from it: $1,872,739 raised
in FY26, +16% on FY25, FY23 retention of 40 per 100, Individuals' 65% retention
against the national 45.3%, 55 major gift prospects, and the FY29 Foundations
target at 2% and 5% growth. If the sample deck changes, update `SLIDES` and `data.js`.

## Assets

- `assets/h*.png`: the five highlighted pages, plus FY21 and FY22 for the donor
  journey, rendered at 3200px from the sample `HF full.pdf` (`pdftoppm -r 320`).
- `assets/big/`: every analysis page (4–31) at 1600px.
- `assets/grid/`: the same pages at 480px.
- `assets/thumb_*.png`: the "how it works" cards, captured from the reel itself
  by `thumbs.js`.
- `mapframes/`: 114 frames of the real Interactive Donor Map zooming in and
  switching to the giving heat map. They were recorded by `mapshoot.js`, which drives the
  map HTML the pipeline builds: `node mapshoot.js "path/to/Interactive Donor Map.html"`.
  The map tiles are fetched live, so a re-shoot can look slightly different.
- `fonts/`: Montserrat and Playfair Display (SIL Open Font License), so it renders
  the same on any machine.
- `data.js`: the Money Map's list counts (scene D's circles) and the modeling rows
  (scene E). The counts are what the pipeline gives the sample client.
- `assets/wordmark.png`: the logo on the Money Map's dashboard, from `hf_money_map.js`.
