# Black or Blue?

A phone web app that tells you whether the piece of clothing in the box on screen is **black**
or **blue** (or **neither**, and roughly what colour it is instead), with particular care for the
hard case of very dark navy under warm indoor lighting.

![Screens: black with a tip under warm light, calibrating with white paper, jeans read as blue, a "Neither" answer, and confirming a held answer](docs/screenshots.jpg)

*(Screenshots use a synthetic camera feed from the end-to-end test.)*

## Using it

1. Open the page on your phone over **HTTPS** (browsers only allow the camera on secure pages)
   and tap **Allow camera & start**.
2. Fill the box with plain fabric. The answer appears right under the box in big letters:
   **BLACK** or **BLUE**, with a question mark (**BLUE?**) when it's only leaning. The bar
   shows where it sits between black and blue (the yellow mark is the dividing line), and the
   line under it says what it sees and how sure it is (*very sure*, *sure*, *fairly sure*,
   *close call*). If it's clearly another colour, it says **NEITHER** and names the colour
   family (red / burgundy, brown / tan, green, purple / violet, teal…).
3. Follow the tip under the answer when there is one. Each tip has a button that fixes the
   problem where it can, such as *Turn on light* or *Calibrate*.
4. Under warm bulbs, choose **White paper** at the bottom (or swipe sideways across the camera
   to change mode). The app walks you through it: fill the box with printer paper under the
   same light, wait for "Looks good", tap *Use this paper*.
5. **Teach it:** tap **Hold** (the shutter button) on clothes you know, then answer
   *Is this right?* (*Yes*, or *No, it's black / blue*).

The camera fills the screen and everything else stays out of its way. The pill at the top shows
the light correction in use and when you last calibrated. On landscape phones the answer sits
beside the box. The sliders button (bottom-left) opens **Settings**.

### Install it as an app

It's a Progressive Web App: install it once and it opens straight into the camera, full-screen,
and works offline.

- **Android (Chrome, Edge, Samsung Internet):** tap **Install app** on the start screen, or
  *Settings → App → Install*. You can also use the browser menu → *Install app*.
- **iPhone / iPad (Safari):** tap **Install app** for the steps: Share → *Add to Home Screen* → Add.
- **Desktop Chrome / Edge:** use the install icon in the address bar.

Once installed, *Settings → App* shows "Installed ✓" and the version, which is the deployed
commit. On iPhone, a home-screen app keeps its own storage separate from Safari. Use
*Settings → Backup* to move a calibration across.

### Hosting (GitHub Pages via GitHub Actions)

`.github/workflows/pages.yml` runs on every push. It:

1. installs with `npm ci`, then runs `npm run typecheck` and `npm test` (unit tests, layering
   checks and the spectral-simulation checks);
2. builds with Vite (`npm run build`), stamping the commit id into the app's version and the
   service worker's cache name, so installed copies pick up the new version and drop the old
   offline cache;
3. checks the build: the stamps are present and every URL is relative (the site lives under
   `/black-or-blue/`);
4. on `main` only, uploads `dist/` and deploys it with `actions/deploy-pages`.

Other branches get the same checks without deploying. One-time repository setting:
**Settings → Pages → Build and deployment → Source: GitHub Actions**. The site is then at
`https://<owner>.github.io/black-or-blue/`. It can also be started by hand from the Actions tab
(*Run workflow*).

`dist/` is plain static files, so any HTTPS host works too. Desktop browsers treat `localhost`
as secure. A phone on your LAN needs HTTPS, for example through a tunnelling service.

## How it decides, and why

Telling black from navy indoors is hard for three reasons:

1. **Auto-exposure** brightens a black shirt toward mid-grey, so brightness tells you almost nothing.
2. **Warm bulbs have little blue.** A 2700 K lamp emits about 6× less power at 450 nm than at
   650 nm. Navy is "blue" only because it reflects a bit more short-wavelength light, so under
   warm light it gets very little of the light that would show its colour.
3. **Phones deliberately leave warm light looking warm.** Their auto-white-balance only partly
   neutralises tungsten, so blacks come out brownish and dark navy comes out near-neutral.

The pipeline (`src/analysis/`) handles each of these:

| Step | What | Why |
|---|---|---|
| Robust sample | The box at camera resolution (up to 240×240, from a 1080p stream) → linear light → drop clipped pixels → average the **darker half** (5th–50th brightness percentile) | Glare carries the lamp's colour, not the fabric's. Many fabrics mix dyed threads with lighter ones: denim's white weft, heather fibres, lint. In linear light a white thread is ~10× brighter than indigo, so a plain average makes jeans read grey. The dye is in the darker pixels, and threads stay separable only if the box isn't downsampled first. Averaging in linear light and *then* taking ratios is far less noisy than per-pixel ratios. |
| Mixed threads | Compare the darker and brighter halves: much brighter *and* a different tint → "ignoring light threads" | Explains what it did. The comparison cancels the light's own tint, so it works before white balance. |
| Tint, not brightness | `blueness = ln B − ½(ln R + ln G)` (plus a red↔green axis) | A ratio, so it doesn't care what auto-exposure did. 0 = neutral; positive = bluer than neutral. |
| Remove the light | Subtract the light's own blueness, by mode (below) | White balance in log space is subtraction. |
| Black or blue at all? | Distance from the black-or-blue region (neutral, plus hues within 22° of blue on the purple side and 34° on the teal side), in units of how uncertain the light correction is | Lets it say **NEITHER**. The uncertainty is lopsided: a leftover warm cast is likely (under a bulb a black shirt really does look brown to the camera), a red or green one isn't. So with Quick correction brown needs to be far from neutral, while red, green and clear purple are called at once. |
| Decide | Logistic around a boundary, widened by measurement uncertainty | Patterned, shaky or noisy readings report "close call" instead of confidently flipping. |
| Learn | Your labelled samples move the boundary, and count as black-or-blue for the NEITHER check | The black/navy line is partly a matter of taste and dye. |

### Light correction (white-balance modes)

| In the app | Light estimate | Good for |
|---|---|---|
| **Quick** (camera WB) | None beyond the phone's own | Daylight, or with the phone's light (torch) on |
| **Auto** (scene) | "Shades of Grey" (p = 6) over everything *around* the box, ignoring clipped, dark and strongly coloured pixels; applied at 70 % strength | When walls, sheets or paper are visible around the garment |
| **White paper** (white reference) | A white/grey paper reading you capture, stored on the device | Anything, especially warm or mixed lighting. Most reliable. |

When you set a white reference on a browser that supports it (Chrome on Android), the app also
**locks the camera's white balance**, so the phone can't re-tint between the paper and the garment.
The reference remembers whether the phone's light was on and offers to recalibrate if that no longer matches.

### Choosing the defaults: spectral simulation

`npm run simulate` renders fabric reflectance spectra (neutral and warm blacks, charcoal, a
borderline blue-black, very dark navy → royal blue) and woven/mixed fabrics (dark raw denim and
mid-wash jeans with an ecru weft, navy heather, and black denim with a grey weft and charcoal
heather, which must stay black) under tungsten, warm LED, warm fluorescent,
neutral LED, phone-torch and daylight spectra. It uses CIE colour-matching functions, a camera
whose auto-WB only partly adapts (60–100 %), flare, texture, noise and 8-bit encoding, and
runs the results through the same code the app uses. Findings:

- **With a white reference:** every black (including black denim and charcoal heather) lands
  within ±0.05 of 0, the darkest navy at ≥ +0.45 and dark raw denim at ≥ +0.31 under every light.
  The default boundary of **+0.20** separates them all.
- **Denim:** a plain average of the box read dark raw denim at +0.07 to +0.24, so it came out
  "black" in most conditions. Averaging the darker half fixes that. If the threads are blurred
  together (camera too far away or out of focus), no averaging can separate them again, so hold
  the phone close to jeans.
- **Camera WB + torch:** also clean at +0.20.
- **Camera WB under warm light:** blacks read as low as −1.0, and very dark navy can read
  negative. This is why, with Quick correction under warm light, the app shows a tip with a
  *Turn on light* (or *Calibrate*) button.
- The deliberately **borderline blue-black** lands near the boundary in every mode. That case is
  subjective, and teaching the app your own samples is how you settle it.
- **NEITHER:** no black or blue fabric (including denim, heathers and a violet-leaning blue)
  reads as "neither" in any mode, light or white-balance setting. Brown, burgundy, forest green,
  olive, mustard and red all read as "neither" with a white reference or the torch. In Camera WB
  under warm light, burgundy and purple can pass as black or blue, because the leftover cast
  pushes black that way too. A bluish purple whose red only starts at 590 nm looks violet-blue
  under a warm LED (whose phosphor fades there) even with a white reference. That's genuine
  metamerism, not something a camera can undo.

## Calibration (persistent)

Everything lives in `localStorage` on the device. In **Settings** you can:

- **White paper calibration:** recalibrate, see when it was done and what tint the light had, or remove it.
- **Your examples** (labelled samples from *Is this right?*): shown on a black↔blue strip together
  with the dividing line and a live marker. Each light-correction mode has its own examples,
  because each mode's numbers differ. With both classes,
  the boundary sits where each class is equally many of its own standard deviations away. With
  only blacks it sits just above them, and with only blues just below them. Delete outliers individually.
- **When unsure, lean towards:** a manual nudge toward black or blue on top of everything else.
- **Box size, how quickly the answer updates, Auto strength, show measurements** (a live debug readout).
- **Phone light, colour-balance lock, lens choice** (shown only when the browser supports them).
- **Export / Import** calibration as JSON, e.g. to move it to another phone. **Reset all.**

## Browser support

| | Camera | Torch | WB lock |
|---|---|---|---|
| Chrome / Edge / Samsung Internet on Android | ✓ | ✓ (most phones) | ✓ (most phones) |
| Safari on iOS / iPadOS | ✓ | varies by version | ✗ |
| Desktop browsers | ✓ (webcam) | ✗ | varies |

On iPhone, use **White paper** correction in good light. Features the browser doesn't support are simply hidden.

## Development

Vite and TypeScript (strict). Needs Node 22.

```
npm install
npm run dev        # dev server with hot reload on :5173 (no service worker in dev)
npm run typecheck  # tsc over the app, the service worker, the build config and the tests
npm test           # Vitest: unit tests, layering checks, simulation-based regression checks
npm run simulate   # print the spectral simulation tables
npm run build      # production build into dist/ (BUILD_ID=<id> sets the version)
npm run preview    # serve dist/ on :8080, then in another terminal:
npm run e2e        # headless Chromium (Playwright) with a synthetic camera drives the real UI
```

## Architecture

`src/` is split into layers. Each depends only on the ones above it in this list, and
`test/architecture.test.ts` fails the build if an import crosses a line it shouldn't.

| Folder | Holds | May import |
|---|---|---|
| `analysis/` | Colour maths: linear light, the box's robust tint, the scene's light, the black/blue boundary, the "neither" check, colour names | — |
| `lib/` | `Store<T>`: a tiny observable value with `select` for watching one slice | — |
| `core/` | The app's rules, with no browser APIs: turning a measurement into a `Reading`, smoothing, tips, wording, the white-paper checks, what a held answer offers | `analysis` |
| `state/` | What's saved (`AppState`, its pure update functions, persistence) and what the screen is doing (`Session`: live, held or calibrating) | `analysis`, `core` |
| `camera/` | The camera: start/stop, torch, colour-balance lock, lenses, the frame loop, reading pixels out of the box | `analysis`, `lib` |
| `ui/` | DOM views. Each renders props and reports events through callbacks | `analysis`, `core` |
| `features/` | Use cases: live analysis, calibration, holding and teaching, switching modes, settings, starting the camera, installing | everything above |
| `app/` | `create-app.ts`, the composition root that creates and connects everything, and `presenters.ts`, which turns state into each view's props | everything |
| `sw/` | The service worker, built to `/sw.js`. `build/service-worker-plugin.ts` fills in its precache list and cache id | — |

### Single responsibility, by example

- **One job per view.** The old `js/app.js` (1,100 lines) did everything. Now `ReadoutView`
  only draws the answer, `HintView` only the tip, `TargetView` only the box, and so on. None of
  them decides anything: they get props and report clicks.
- **Deciding is separate from showing.** `core/hints.ts` decides which tip applies (glare,
  too dark, warm light, wrong light for the calibration…), `core/wording.ts` puts a reading into
  words, and `app/presenters.ts` combines them into props. All three are pure functions tested
  without a browser (`test/core.test.ts`, `test/presenters.test.ts`).
- **The camera is just the camera.** `camera/camera.ts` starts streams, toggles the torch and
  locks white balance. *When* to lock (on calibrating, and 1.5 s after the camera starts so its
  auto white balance can settle first) and what to say when it fails belong to the
  `features/calibration.ts` and `features/camera-control.ts` use cases.
- **State changes are small pure functions.** `state/app-state.ts` has one function per change
  (`setMode`, `setWhiteRef`, `addSample`, …), and `state/persistence.ts` only saves, loads and
  checks data. The store only holds the value and tells listeners.
- **The build owns build-time facts.** The service worker doesn't know its file list.
  `build/service-worker-plugin.ts` writes it in after bundling, along with a cache id hashed
  from the output.

### Low coupling, by example

- **Tips name actions; they don't run them.** `hintFor` returns `{ action: { id: 'torch-on' } }`.
  Only `create-app.ts` maps `'torch-on'` to `cameraControl.setTorch(true)`, so the rules in
  `core/` never touch the camera or the DOM.
- **Views don't know who's listening.** `new HintView((id) => runHintAction[id]())`, and
  `SettingsView` takes a `SettingsHandlers` object. Views import no feature, store or camera
  code (enforced by the layering test).
- **Features react to state rather than calling each other.** `Calibration` abandons a capture
  in progress by watching `session.phase` and `settings.mode`. `ModeSwitcher` and `Hold` don't
  know it exists. `LiveAnalysis` publishes each box with `onBox`, and the composition root routes
  that to `calibration.addBox`.
- **Dependencies are passed in.** Every feature takes a deps object (stores, `Camera`, a
  `notify` callback), and persistence takes any `KeyValueStorage`. The tests use an in-memory
  map instead of `localStorage`.
- **Views render only when their props change.** `bind(stores, props, render)` recomputes a
  view's props when any store it depends on changes, and calls `render` only if they differ, so
  views never subscribe to stores themselves.

Other files: `index.html` (markup), `src/styles/` (CSS split by area), `public/` (manifest,
icons, store screenshots, copied as-is), `test/` (unit tests, spectral simulation, end-to-end
test).

## Limitations

It's a best guess from a phone camera, not a spectrophotometer. **Grey and white** read as a
neutral "black": auto-exposure hides how light a fabric is, so only its tint is judged. Jeans read reliably only when
the threads look sharp (hold the phone 10–15 cm away). Fabric that is genuinely half blue and half black
(e.g. a blue-and-black check) is read from its darker threads. Very dark fabric under dim light
is noisy, and phone image pipelines differ, so the confidence indicator and your own samples
matter. Optical brighteners in some white paper fluoresce blue under light that contains UV (daylight,
some fluorescent tubes), which makes the reference slightly bluish. Unbrightened paper or a grey card is best.
