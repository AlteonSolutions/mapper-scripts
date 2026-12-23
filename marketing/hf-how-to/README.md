# Hey Fundraiser! – how to submit your data

A 6½-minute, narrated 1920×1080 video for HF clients on the cloud deck. It goes from
downloading the template to downloading the finished files, in five steps. Everything
on screen is the **sample client** ("Synthetic Theatre Co"), not a real one.

This is marketing material. Nothing here is served by Pages or used by the pipeline.

## Rebuild it

Needs Node with Playwright (and its Chromium), Python with numpy, ffmpeg, and this
repo's `node_modules`. The recordings and sample workbooks are not kept here (about
240MB); the first two commands make them.

```bash
export NODE_PATH=$(npm root -g)
node fixtures.js                        # the two sample workbooks
MAPS_MS=40000 node record.js            # the whole run, about four minutes
./render.sh                             # "HF How to Submit Your Data.mp4"
```

Re-record whenever the form or the mapping steps change, so the video shows the tool
as it is. The recorder drives this checkout's `mapper.js` in a real browser. `env.js`
answers Power Automate and the maps service locally, so nothing reaches production.

To check a change without a full render, `node beats.js` lists every scene with its
times, and `node shoot.js 30 140.5,158` writes stills to `frames/`.

## How it is built

`howto.html` is a deterministic animation: `render(t)` draws the frame at t seconds.
The script is near the top, in order: `STEPS`, then one entry per scene.

- **Narration sets the pace.** Each cue is `[when, clip, caption]`. A clip never starts
  before the one before it has finished, and a recording stands still until its clip
  can start. Changing a line moves everything after it by itself.
- **Marks** (the brackets) follow events in the recording, not fixed times, so they
  still land after a re-record.
- The file picker is drawn, because the browser's own cannot be recorded.
- The spreadsheet scenes are a recreation of the template (`template.js`).
- The first upload is a file with its Gift Date heading missing (`assets/first-try/`), and
  the fixed one follows within five seconds, before "Still working…" can appear.
- The recorder hides the panel's "Videos from Mary" links, which are placeholders until
  she sends the real ones.

## Narration

ElevenLabs, model `eleven_v4`, voice "Jo" (`jemqINv7N9LKUclcLQnU`). `NARRATION.md` has
every line by clip. To change one, generate it with the same voice and model, save it
as `vo/<clip>.flac`, and put its length in seconds in `vo.js`. `VOFF` in `vo.js` holds
the moments inside a clip where something appears on screen (the four checks, the four
kinds of mapping, the spotlight list, the four files).

### While the script is still changing

ElevenLabs charges for every generation, so until the video is final a changed
sentence gets a free offline voice instead:

```bash
python3 draft.py g2 0-4.30 "Aim for six to ten years of giving, but no more than ten. That keeps your analysis focused on recent trends."
```

That keeps Jo up to 4.30s into the clip, speaks the new words after it, and updates the
length in `vo.js`. Drafts go in `vo/draft/` and play in place of the clip in `vo/`;
`render.sh` prints "NOT FINAL" and lists them. **The clip in `vo/` still says the old
words**, or is missing if the line is new. When the video is final, generate each line
listed there once as Jo from `NARRATION.md`, save it in `vo/`, update its length in
`vo.js`, and delete the draft.
