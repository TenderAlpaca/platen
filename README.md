# Platen

A typewriter in the browser. You see the sheet from above, lit at the typing line, and it slides under a fixed print point as you type. Every strike is stamped with its own ink, wear and misalignment, and every machine has its own synthesized sound.

## What's in it

- **17 machines**, from the Sholes & Glidden and the Hammond Multiplex to the IBM Selectric, the Olivetti Valentine, the Adler Standard and modern electronics with a line-memory display. Each one has its own typeface, pitch, quirks and sound.
- **The machine itself** around the paper, in each model's own colours: the platen and its knobs, the paper bail and the return lever travel with the carriage, the ribbon lifts as the typebars come up through the opening, and the keys go down as you type. Click (or tap) a key to type it. It steps aside when you look around the page or pick up a tool, and can be switched off under Desk and light.
- **Type pressed into the paper,** lit from wherever the light is: the lamp, the window or the candle. Ink sits heavier at the edges of each letter, the sheet's shadow falls away from the light, and the paper has a faint cockle.
- **Real typewriter behaviour:** a margin bell, carriage return, half-line platen moves, backspace-and-overstrike, correction fluid and lift-off tape, jams if you type too fast, a ribbon that fades, a red half on two-colour ribbons, carbon copies, and dead keys for accents.
- **Three realism presets:** Authentic, Comfortable and Modern, each of which can be fine-tuned.
- **Paper:** bond, cream, aged, onionskin, legal pad or notebook, in A4 or US Letter.
- **The desk:** 10 desk surfaces (wood in planks with real grain, pebbled leather, linen, steel…), a desk lamp, window daylight, candlelight, or light that follows the clock, and background rain, café, fireplace or clock sounds. Varnish catches the light where it falls, everything on the desk casts its shadow away from the light, and the far and near edges of the desk are a little out of focus.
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
- **Your files** (the Files button, or Ctrl+O): the desk, a **filing cabinet** of folders with typed tabs, a **shelf** of binders and the books they become, a **letter tray** of sealed envelopes, and a **bin**, or **All** of them as one list, newest first. Anything can be read through without putting it in the machine.
  - **Search** (Ctrl+F, or just start typing in your files) finds a word in any title or on any sheet, accents or not, and opens the reader on the sheet it's on. A sheet thrown in the bin can be found there until the bin is emptied.
  - The paper remembers what happens to it: sealing an envelope folds the letter in three, the bin crumples it, a binder punches it. Fish a sheet out of the bin and it comes back crumpled; the **iron** on the tool rail flattens it a little more with each pass, never all the way. Type struck across a crease breaks up.
  - A binder can come out for more typing and go back; **bound as a book** it gets a cloth cover, its pages turn, and it saves as a booklet PDF ready to fold.
  - Emptying the bin deletes for good, thrown-away sheets included: everything typed on them is wiped from their document's history.
- **On a phone or tablet:** tap the paper or the keyboard button to type. A row of the machine's own keys sits above the on-screen keyboard: carriage left and right, the platen up and down (held, they repeat), tab, correct the last letter or word, and undo. The desk tools work at a ring just above your fingertip, so your finger isn't over what you're doing; a quick tap still acts right under it, and holding still for a moment before dragging runs the marker, tape, fluid or eraser along the text.
- **The paper remembers.**
  - **Hold it up to the light** (Alt+U): a low lamp rakes across the sheet and every letter is a dent; against the window the fibres, the watermark and the type show through; turned over, it all reads backwards, the dents standing up as bumps. Drag (or tilt a phone) to move the light; scroll or pinch to look closer.
  - A **backing sheet** behind the paper (an option, under Paper and ribbon): every letter typed presses into it, sheet after sheet. Hold it up to the light, or take it out and shade it with the **side of the pencil** (Alt+Shift+P): the graphite skips the dents and what was typed comes up white.
  - **The ribbon** keeps every letter struck since it was fitted, blacked out or not: a film ribbon as clean gaps with no spaces, a cloth one piled up over itself.
  - A **lighter** (Alt+Shift+B): hold the flame to a sheet until it catches and it burns away. Burnt is gone for good, but the ribbon and the backing sheet remember. A whole document can be burnt from your files.
- **Replay** of a whole document keystroke by keystroke, and **export** to PDF, PNG, plain text or a backup file.
- **Paste to type:** Ctrl+V (⌘V on a Mac) types out pasted text at a set speed.

## Running it

There's no build step and nothing to install. Because it uses JavaScript modules, it has to be served over HTTP; opening `index.html` straight from disk won't work.

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

`npx serve` or any other static file server works too.

## Tests

```sh
npm install                          # once: the test runner and the fonts it serves locally
npx playwright install chromium      # once: the browser the tests drive
npm test                             # everything
npm run test:unit                    # just the model tests (plain Node, quick)
npm run test:browser                 # just the browser tests
```

The model tests (`tests/*.test.mjs`) check the event log, the reducer and the marking of typing assignments. The browser tests (`tests/browser/*.spec.js`) use Playwright to drive the real app: typing and reloading, the start card, the desk tools, the paper (folds, crumples, the iron, the punch), the bin, your files and searching them, the copy holder, typing class, replay, and a phone-sized screen (the keyboard, the keys above it, and the tools working above the finger). Any error thrown in the page fails a test. GitHub Actions runs both on every push and pull request.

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
- **Rendering** is canvas-based. Glyph sprites are cached per machine, pitch and variant; the page is drawn in tiles; the desk, the machine, lighting and hammer are separate layers. The machine's body is cached per model and zoom; the carriage and keys are drawn live.
- **Sound** is synthesized with the Web Audio API: there are no audio files.

```
index.html             markup and styles
js/main.js             app start-up and wiring
js/model.js            events, reducer, text reconstruction
js/profiles.js         machines, papers, desks, ribbons
js/machine.js          turns key presses into events, with timing and jams
js/input.js            keyboard, touch and pointer handling
js/audio.js            sound synthesis
js/render/             page, ink, paper, desk, lighting, camera, hammer, the machine, desk marks
js/features/           replay, export, import, paste-to-type, desk tools, ditto copies and envelopes
js/ui/                 menu, top bar, tool rail, line gauge, zoom bar, stamp tray, dialogs, hints, shortcuts card
js/vendor/             jsPDF 2.5.1 (MIT licence) for PDF export
tests/                 model tests (Node) and browser tests (tests/browser, Playwright)
```

## Fonts

Typefaces are loaded from Google Fonts: Special Elite, Courier Prime, Cutive Mono, IBM Plex Mono, IBM Plex Sans, IBM Plex Serif, Lekton, Oswald (the stamps), Caveat (pen corrections on the drafts), PT Mono and Xanh Mono. The browser tests serve the same fonts from the @fontsource packages instead. All of them are under the SIL Open Font Licence.
