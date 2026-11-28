# Platen

A typewriter in the browser. You see the sheet from above, lit at the typing line, and it slides under a fixed print point as you type. Every strike is stamped with its own ink, wear and misalignment, and every machine has its own synthesized sound.

## What's in it

- **17 machines**, from the Sholes & Glidden and the Hammond Multiplex to the IBM Selectric, the Olivetti Valentine, the Adler Standard and modern electronics with a line-memory display. Each one has its own typeface, pitch, quirks and sound.
- **Real typewriter behaviour:** a margin bell, carriage return, half-line platen moves, backspace-and-overstrike, correction fluid and lift-off tape, jams if you type too fast, a ribbon that fades, a red half on two-colour ribbons, carbon copies, and dead keys for accents.
- **Three realism presets:** Authentic, Comfortable and Modern, each of which can be fine-tuned.
- **Paper:** bond, cream, aged, onionskin, legal pad or notebook, in A4 or US Letter.
- **The desk:** 10 desk surfaces, a desk lamp, window daylight, candlelight, or light that follows the clock, and background rain, café, fireplace or clock sounds.
- **Zoom** from the whole page down to a single letter filling the screen: the slider in the bottom-right corner, Ctrl+scroll, Ctrl + plus/minus, or a pinch. Drag with the right mouse button (or scroll) to move around the page.
- **Keyboard shortcuts for everything**, on one rule: plain keys type, Ctrl (⌘ on a Mac) does what it does in any app, and Alt (⌥) works the machine and the desk, mostly by first letter (Alt+P pencil, Alt+S stamps, Alt+R red ribbon…). Ctrl+/ shows them all on a card; every button's tooltip shows its keys too.
- **The tool rail** on the right edge holds what a typist keeps within reach (on a phone it folds into one handle):
  - a **pencil** and a **fountain pen** for notes and signatures, and a **mug** that leaves coffee rings (rush it and it spills);
  - **correction fluid** you brush on (type on it while it's wet and the letter smears), a **correction tab** that retypes the mistake in white powder, and a **typewriter eraser** with its steel shield;
  - a **black marker**, **redaction tape** and **rubber stamps** (TOP SECRET, APPROVED, RECEIVED with the date, your own wording…). Redacted text stays out of the text export;
  - a **loupe**, a typist's **line gauge**, and a **type brush** for when the e, a and o fill in with ink (optional, under Realism);
  - **ditto copies** in fading purple, and an **envelope**: the sheet folds in three, goes in, and comes out addressed, stamped and postmarked.
  - a **speed gauge** that stands on the desk like a 1930s dial: the needle and the figures show your words a minute as you type, a red telltale keeps your best, and an odometer counts the words;
  - **typing assignments** on a copy holder beside the paper: letters to copy, rough drafts with pen corrections, and telegrams off the tape. The clock starts with your first key, and the work is marked the old contest way (ten words off for every error) and stamped with a grade.
- **Things on the desk** (optional): the mug, pencil and pen can also sit beside the paper. A fresh ribbon gives you inky fingers.
- **Replay** of a whole document keystroke by keystroke, and **export** to PDF, PNG, plain text or a backup file.
- **Paste to type:** Ctrl+V (⌘V on a Mac) types out pasted text at a set speed.

## Running it

There's no build step and nothing to install. Because it uses JavaScript modules, it has to be served over HTTP; opening `index.html` straight from disk won't work.

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

`npx serve` or any other static file server works too.

## Publishing on GitHub Pages

1. Push this folder to a repository.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, and save.

After a minute the site is at `https://<your-user-name>.github.io/<repository-name>/`.

## Where documents are kept

Documents and settings are saved in the browser's IndexedDB, on that device and in that browser only. To move a document somewhere else, use **Export → Backup** and open the `.platen.json` file on the other side (drag it onto the page, or use **Documents → Open a file**).

## How it works

- **The document is a list of events** (strikes, returns, corrections, sheet changes and so on), stored as compact tuples. Everything on the page is derived from that list by a pure reducer in `js/model.js`, so undo, replay and exports all come from the same data. Checkpoints keep long documents fast.
- **Every random-looking detail is seeded.** Ink density, jitter, wear, coffee rings and thumbprints all come from a seed stored with the event, so a document renders identically every time it's opened.
- **Rendering** is canvas-based. Glyph sprites are cached per machine, pitch and variant; the page is drawn in tiles; the desk, lighting and hammer are separate layers.
- **Sound** is synthesized with the Web Audio API: there are no audio files.

```
index.html             markup and styles
js/main.js             app start-up and wiring
js/model.js            events, reducer, text reconstruction
js/profiles.js         machines, papers, desks, ribbons
js/machine.js          turns key presses into events, with timing and jams
js/input.js            keyboard, touch and pointer handling
js/audio.js            sound synthesis
js/render/             page, ink, paper, desk, lighting, camera, hammer, desk marks
js/features/           replay, export, import, paste-to-type, desk tools, ditto copies and envelopes
js/ui/                 menu, top bar, tool rail, line gauge, zoom bar, stamp tray, dialogs, hints, shortcuts card
js/vendor/             jsPDF 2.5.1 (MIT licence) for PDF export
tests/                 model tests for Node
```

## Tests

The model tests run in Node 18 or later:

```sh
node tests/model.test.mjs
node tests/machines.test.mjs
```

## Fonts

Typefaces are loaded from Google Fonts: Special Elite, Courier Prime, Cutive Mono, IBM Plex Mono, IBM Plex Sans, IBM Plex Serif, Lekton, Oswald (the stamps), PT Mono and Xanh Mono. All of them are under the SIL Open Font Licence.
