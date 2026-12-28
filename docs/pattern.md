# Guided voice tour — the pattern (from FieldProof, 2026-06-11)

A first-time-user tour that walks the REAL app page by page with a floating
guide card and ElevenLabs voice narration. No library. Born on FieldProof;
designed to be dropped into any app. Jez: "instead of me doing demos" — the
app carries its own demo, narrated consistently, never distracted.

> This doc is the deep reference behind **Walkabout** — design rationale and
> every gotcha earned in production. The working files live in this repo's
> `templates/`; the Claude Code skill is `skill/SKILL.md`.

> **⚠ Contributing back? Anonymise first — this is a PUBLIC repo.** When you
> improve Walkabout from work on a real app, contribute the GENERALISABLE
> pattern only. Never commit project or client specifics: no client/company
> names, no internal product names, no hostnames/URLs, account or zone IDs,
> tokens, secrets, real emails, file paths, schema/table names, or anything
> that identifies whose app it was. Anonymise to the shape ("a Cloudflare
> Workers BI app", "a multi-tenant dashboard", "a shadcn host") — exactly as
> the lessons list already does. The lesson is the gift; the client's identity
> is not yours to share.

## Canonical source + prerequisites (cold-start)

The working files are in this repo's `templates/` (lifted from FieldProof,
the first production deployment). Map:

| What | File |
|---|---|
| Tour component (full: spotlight cues, auto-advance, pause-on-wander, keyboard, deep links) | `templates/Tour.tsx` |
| Steps config + localStorage helpers | `templates/steps.ts` (+ generated `cues.gen.ts`) |
| Halo CSS (`.tour-spotlight` + conic `::after` ring, `tour-draw`/`tour-breathe` keyframes, `@property` sweep/ring, reduced-motion guard) | `templates/halo.css` |
| Audio + cue generator | `templates/gen-tour-audio.py` |
| Tour → video recorder | `templates/record-tour.mjs` |
| Feature-demo recorder (timed actions) | `templates/record-demo.mjs` |
| Ask-the-app: guide content, ask/log routes, widget | `templates/assist-knowledge.ts`, `templates/assist-routes.ts`, `templates/Assist.tsx`, `templates/questions.sql` |

Prerequisites a fresh session must know:

- **ElevenLabs key**: `ELEVENLABS_API_KEY` env var. `eleven_turbo_v2_5`
  for drafts; a richer model (v3 / multilingual v2) for final renders.
- **Recorders need**: Node + `playwright` as a devDependency (browsers are
  usually already cached in `~/Library/Caches/ms-playwright`), `ffmpeg` +
  `ffprobe` (homebrew). Recording runs headless — the user sees nothing.
- **The app needs**: seeded demo data that looks good on camera, a headless-
  friendly sign-in (FieldProof: API key into localStorage), and `data-tour`
  attributes on highlighted elements.

If the FieldProof files are unreachable, the component is rebuildable from
this behavioural spec: a fixed bottom-right card (`z-[1100]`) holding step
title/body/dots/Back/Next/pause/mute; one effect keyed on the step index
ONLY that navigates to `step.path`, plays `new Audio(step.audio)`, drives a
spotlight selector from `ontimeupdate` against the cue list, auto-advances
~1.4s after `onended` (never on the last step); a second effect haloing the
active selector with retries; a wander-detector that pauses when
`location.pathname !== step.path` after first arrival. Every trap you'll
hit doing this is in "Hard-won gotchas" below.

## Why this shape works

- **Real pages, not screenshots.** The tour navigates the live app with live
  (demo) data. The user is already *in* the product when the tour ends.
- **Voice over text.** The card holds two lines; the narration holds the
  detail. People listen while their eyes wander the page — that's the demo
  experience.
- **No library.** Tour libraries (Shepherd, Intro.js…) fight your router and
  your styles. ~200 owned lines beat a dependency here.

## The four pieces (copy these from FieldProof)

| Piece | FieldProof file | What it does |
|---|---|---|
| Steps config | `src/client/tour/steps.ts` | `[{ path, title, body, audio, highlight? }]` + localStorage seen/done helpers |
| Tour component | `src/client/components/Tour.tsx` | `useTour()` hook, `<TourOffer>` (first-visit card), `<Tour>` (guide card: navigate → narrate → moving spotlight → auto-advance; dots, Back/Next, pause/play, mute) |
| Audio generator | `scripts/gen-tour-audio.py` | Segmented scripts → ElevenLabs `/with-timestamps` → `public/tour/step-N.mp3` + generated `tour/cues.gen.ts` |
| Shell wiring | `App.tsx` (~10 lines) | `const tour = useTour()` → render offer + tour when authed; footer "Take the tour" → `tour.start` |

Plus ~6 `data-tour="…"` attributes on the elements steps spotlight, and one
CSS class (`.tour-spotlight` halo + pulse keyframes in `index.css`).

## The recipe for a new app

1. Copy `Tour.tsx`, `tour/steps.ts`, the CSS halo block, the generator script.
2. Rewrite the steps: one per page, 5–8 steps max. Card `body` = 2 lines;
   narration = 2–5 **(selector, text) segments** per step, 3–5 conversational
   sentences total (write like you're showing a mate, end the last step with
   "that's the tour"). Each segment describes ONE section of the page, in
   the order they appear top to bottom.
3. Add a `data-tour` attribute to every element a segment describes
   (~2–3 per page).
4. Run the generator (`ELEVENLABS_API_KEY` env var;
   voice **Charlie** `IKne3meq5aSn9XLyUdCD` = warm Australian male,
   `eleven_turbo_v2_5`, `mp3_44100_64` ≈ 150KB/step). It writes the MP3s AND
   `tour/cues.gen.ts` — commit both.
5. Wire `useTour()` into the app shell + a footer/menu "Take the tour".

## The timing model (choose the easy one)

Timing is the part that LOOKS hard and isn't — IF you keep the model simple:
one audio file per step, nothing synchronised below step level.

- **Auto-advance makes it a hands-free demo**: `audio.onended` → ~1.4s breath
  → next step. The user can sit back and watch the whole thing, or grab
  Back/Next at any point. The LAST step never auto-advances — it waits for an
  explicit Finish so the tour doesn't vanish mid-thought.
- **Pause must cancel a pending advance too** (keep the advance timer in a
  ref so the pause handler can clear it). Resume after the narration already
  ended just replays the step — acceptable semantics, no special case.
- **Pause-on-wander**: when the user navigates off the step's page mid-
  narration, the guide pauses itself with a hint ("Paused while you explore —
  play picks up where it left off"); play navigates back and resumes. The
  subtlety: an `arrivedRef` (set true once `location.pathname === step.path`,
  reset per step) distinguishes the tour's OWN navigation from the user's —
  without it the wander-detector pauses the tour on every step transition.
  Second subtlety: **the wander effect needs the step index `i`
  in its deps.** Consecutive steps sharing a path/tab leave the effect's other
  deps unchanged, so after the narrate effect resets `arrivedRef` it's never
  re-marked — wander pause is silently dead for the second step. Template fixed.
- **Niceties worth the ~20 lines**: ←/→ keyboard stepping + Esc to close
  (skipped while typing in a field); `?tour=N` deep links for support
  ("click this and listen" — starts at step N; a fresh load has no gesture,
  so catch the blocked `play()` and open paused, play one tap away);
  `prefers-reduced-motion` stops the halo pulse.
- **Narration doesn't wait for the page.** Lazy routes/queries render after
  navigation; the spotlight retry loop absorbs that, and scripts open with an
  intro sentence so the page has a second to land. Don't build a "page ready"
  gate — it's complexity the intro sentence already buys you.

## The moving spotlight (segment-level sync — build this, it's cheap)

A static halo on one element while the voice tours the whole page is
decoration. The upgrade that makes it feel magic: **the spotlight scrolls
down the page WITH the narration**, lighting each section as the voice
reaches it. Jez, watching the static version: "I don't think it serves much
purpose if it's just highlighting the first thing on the page." Correct.

The trick is that you never hand-time anything:

1. Write each step's script as ordered **(selector, text) segments** in the
   generator — one segment per page section the voice describes.
2. Generate via ElevenLabs **`/with-timestamps`** (same price, returns
   `alignment.character_start_times_seconds`). The segment's start second =
   the start time of its first character in the joined text. Emit a
   generated `tour/cues.gen.ts`: `{ 'step-1': [{selector, at}, ...] }`.
3. In the Tour, drive the spotlight off **`audio.ontimeupdate`**: the latest
   cue with `at <= currentTime + 0.3` wins (the 0.3s lookahead moves the halo
   just before the voice lands on it). Pausing the audio pauses the spotlight
   for free; re-records regenerate the cues automatically.

Notes: each cue target needs a `data-tour` attribute (FieldProof has ~12
across 5 pages); a step can revisit a selector (visits-table → filters →
visits-table); steps with no cues (a full-page map) just skip the halo.
`setState` with the same selector string is a React no-op, so the 4Hz
timeupdate costs nothing. Use a ~50ms initial attempt + the 400ms retry loop —
later cues hit instantly because the page is already rendered.

True word-level sync (halo pulses on "this button HERE") is possible with the
same alignment data but adds nothing over segment-level — stop here.

## Hard-won gotchas

- **Autoplay**: browsers block audio without a gesture. The offer card's
  "Start" click IS the gesture — narration flows from there. Never autoplay
  on page load.
- **Leaflet (or any high-z lib) eats the card**: the guide card must be
  `z-[1100]`, not `z-50` — Leaflet panes go to 1000 (see
  `rules/leaflet-shadcn-zindex.md`). Found live when "the tour broke" on the
  map step.
- **Don't colour-pulse the halo** — an outline that alternates between two
  colours reads as "the image is blinking/flashing" during narration. Keep
  the outline colour steady and breathe a soft box-shadow glow instead
  (3s cycle). Found by Jez watching the recorded tour.
- **Colour the halo from `--primary`, not hardcoded hex** — the template
  carries FieldProof's sage→green; transplanted verbatim onto a differently
  branded app it ships a green halo that nobody sees until mid-tour. Drive the
  ring + glow off the host's `--primary` token instead (`color-mix(in srgb,
  var(--primary) 55%, white)` while drawing → `var(--primary)`; glow =
  `var(--primary)`). Then it brands itself AND a later reskin recolours it for
  free. Proven on a real rebrand: the halo changed colour with zero
  tour edits. (`@property` initial-value can't take `var()`; leave it a literal
  — it only shows for a frame before the keyframe runs.)
- **Spotlight needs retries**: lazy routes + queries render at their own
  pace. Retry `querySelector` ~10× at 400ms before giving up, and remove the
  halo class on cleanup.
- **The narrate effect's deps must be `[i]` ONLY** (the step index). React
  Router's `navigate` changes identity on every location change, so listing
  it (or anything location-derived) as a dep means any click that navigates
  mid-tour re-runs the effect — audio replays and the user gets yanked back
  to the step's page. Found live on FieldProof (clicking a Visits row
  replayed the narration over and over). A step should fire exactly once;
  exploring the page mid-step is a feature.
  - **The nastier face of this: a hard HANG, not just a replay, when a step's
    path is a self-redirecting index route** (`/dashboard/chat` →
    `/dashboard/chat/{uuid}`, "new X" routes that mint a child on mount).
    With `navigate` in the deps, the step's `navigate(indexPath)` and the
    index's own redirect ping-pong each other forever — the page sits on a
    blank spinner and looks like an unrelated app bug, not a tour bug. The
    `[i]`-only deps fix resolves it (the step navigates once, the index
    redirects once, both settle). Found live; the
    tell is "this one page hangs but a normal sidebar click to it works"
    (the click is a separate event cycle, so it doesn't re-fire).
- **State**: one localStorage key (`<app>:tour` = done|dismissed). Offer once;
  the footer restarts it regardless.
- **Automated verification needs the gesture granted properly.** Playwright's
  `page.click()` IS a trusted gesture (audio plays, auto-advance runs);
  `page.evaluate(() => btn.click())` is NOT — narration silently never
  starts and the tour looks broken in automation while being fine for
  humans. Either use real input clicks or launch with
  `--autoplay-policy=no-user-gesture-required`. (An adopting agent worked
  around this by faking `currentTime` — unnecessary once the flag/click
  distinction is known.)
- **Test by wandering, not by watching.** Every tour bug so far (map z-index
  eating the card, the audio-replay-on-click bug) was found by a human
  clicking around the app WHILE the tour ran — never by replaying it
  passively. Dogfood = start the tour, then go do something else mid-step.

## The companion: ask-the-app AI (built on FieldProof 2026-06-11)

The corner button grew into "the Guide": one FAB hosting BOTH the tour and an
"ask a question" panel. Shape (copy from FieldProof):

- `src/server/modules/assist/knowledge.ts` — a plain-prose APP GUIDE string
  (~150 lines): what the app is, every page, every flow, limits, who to
  contact. The assistant's ONLY truth source; updated in the same commit as
  feature changes. System prompt: answer only from the guide, defer to the
  human contact for anything else, plain text, under 120 words.
- `assist/routes.ts` — POST ask (cheap model, **thinking OFF**, ~1s answers,
  rate-limited) + GET questions. EVERY question logged to D1 with asker,
  page path, latency — success or failure.
- `Assist.tsx` — FAB → panel: suggestion chips, thread, input; footer hosts
  "Take the tour" + a link to the question-log page.
- `/questions` page — the log, newest first. The questions users actually
  ask = the roadmap + the next tour script. This is the point.

Verified live: grounded answers cite real thresholds; off-guide questions
(pricing) defer to Jeremy instead of inventing. Gemma 4 26B with
`chat_template_kwargs: { enable_thinking: false }` answers in ~0.5–1s.

## Auto-generated demo VIDEOS (the tour records itself)

Because the tour auto-advances, a narrated walkthrough VIDEO is one command:
`node scripts/record-tour.mjs` → `tour-demo.mp4`. Fully headless — the
user sees nothing, no manual steps, repeat after every release. Jez: "i wont
have to stress about doing the demo walk through videos anymore."

**The approach that works** (copy `record-tour.mjs` from FieldProof):

1. **Playwright `recordVideo`** captures the video — headless, but it has NO
   audio track, so:
2. **The page logs its own audio timing**: `page.addInitScript` patches
   `Audio.prototype.play` to push `{src, t: performance.now()}` to a window
   array before the app loads.
3. **Record in a SECOND page** of the context (do auth/localStorage setup in
   a throwaway first page — localStorage persists per-origin across the
   context). A page's video starts when the page opens, so video t=0 ≈
   `performance.timeOrigin` ≈ the logged `t` values. Open it straight at the
   `?tour=1` deep link.
4. Launch with `--autoplay-policy=no-user-gesture-required` (a deep-linked
   tour has no gesture; without this the blocked `play()` opens the tour
   paused and nothing advances). Wait until all N step srcs appear in the
   log + the last MP3's duration (ffprobe it locally).
5. **ffmpeg muxes the ORIGINAL MP3s** onto the silent video at the logged
   offsets: per-step `adelay=<ms>|<ms>`, then `amix=inputs=N:normalize=0`,
   `-c:v libx264 -c:a aac`. Source-quality narration, sync within ~150ms.

- **Don't capture with Playwright's `recordVideo` — the whole page shimmers.**
  Its adaptive screencast encoder oscillates compression quality frame to
  frame, which plays back as the ENTIRE view (header, footer, everything)
  blinking/flashing several times a second — and an animated halo amplifies
  it by forcing constant re-encodes. Capture LOSSLESS PNG frames via CDP
  `Page.startScreencast` (each frame carries an epoch timestamp), assemble
  with an ffmpeg concat list of real per-frame durations, encode ONCE at
  crf 18. Verified: 94% of still-moment frames byte-identical vs every
  frame churning under recordVideo. Bonus: frame timestamps give exact
  audio alignment. Found by Jez watching the first recorded tour.

**The approach that DOESN'T work — don't re-derive it**: capturing real
browser audio via `getDisplayMedia` tab-capture. It needs a headed browser
and a HUMAN approving the picker (and they must pick the TAB — a window/
screen pick records silent video on macOS), and
`--auto-select-tab-capture-source-by-title` conflicts with
`--use-fake-ui-for-media-stream` ("Could not start video source"). The mux
approach is hands-free, headless, and the audio is cleaner anyway.

Verify by inspection: extract frames at known step offsets (`ffmpeg -ss N
-frames:v 1`) and check the right page + spotlight is showing; `volumedetect`
a narration window vs a gap to confirm speech landed.

**Same harness, scripted feature demos — BUILT** (`record-demo.mjs` on
FieldProof): a demo = ordered segments of `{ say, do?, delayMs? }` — the
narration is generated once via `/with-timestamps` (cached by text-hash, so
iterating on actions costs no credits) and each segment's action fires at
its measured offset while Playwright records. The voice says "type any part
of their address…" and the harness `pressSequentially`'s into the lookup on
cue. ~30 lines of spec per demo, 34s narrated clip out. Verified by frame
extraction: filter applied, text typed, results shown — all in sync.

**The three content tiers** (Jez's model, 2026-06-11) — one engine, three
script lengths:

| Tier | Length | Audience | Source |
|---|---|---|---|
| Quick highlights | 30–45s | socials, home page | short segment script, punchy lines |
| Promo tour | 2–3 min | first-time users, prospects | the in-app tour, recorded |
| Training demos | 30–60s each | existing users learning a feature | `record-demo.mjs` specs with actions |

**Other viewports / device frames**: viewport is one option —
`{ width: 390, height: 844 }` (+ `isMobile`, `deviceScaleFactor`) records a
mobile-view take, 9:16 for YouTube Shorts. For the "looks like a real
phone" effect, composite a device bezel over the clip with ffmpeg overlay,
or record a wrapper HTML page that renders the app in an iframe inside a
phone-frame graphic.

**Same harness, stills**: pause the action script anywhere and
`page.screenshot()` — sequenced, reproducible screenshots for written
how-to guides come from the same demo specs. One spec → video + GIF slices
+ screenshot sets.

**Distribution** (Jez's riff, 2026-06-11): ship the MP4 in the app's static
assets with a `<video controls>` player at the top of the how-it-works page
(FieldProof: `/tour/tour-demo.mp4`, ~9MB — fine for CF static assets);
slice GIFs per step for embedded how-tos (`ffmpeg -ss <offset> -t <dur>`
against the cue offsets); for Jezweb-owned apps the videos can go public /
YouTube; record at a 9:16 mobile viewport for YouTube Shorts.

## The accessibility dividend

A demo script is a machine-driven user (Jez's observation, 2026-06-11: "it
makes sure everything is clickable and usable"). Playwright's actionability
checks — visible, stable, enabled, receives events — fail the recording if a
flow regresses, so demo builds double as smoke tests of every demonstrated
journey. The tour side contributes too: aria-labels on every icon control,
`prefers-reduced-motion` on the halo, and voice+text dual-channel delivery.

Make it count fully: **write demo actions with role-based locators** —
`page.getByRole('button', { name: 'Search' })`, not a CSS selector. A CSS
click passes on a div-with-onclick that keyboard and screen-reader users
can't operate; a role locator only resolves when the markup carries real
roles and accessible names. Demos written this way are an accessibility
regression test you get for free — if the semantics break, the video build
breaks. (`data-tour` attributes stay for the SPOTLIGHT targets, which are
regions, not controls.)

## The verification use: a demo spec is change-proof

The accessibility dividend above is the soft version of a harder claim. **A
Walkabout spec is a change-verification harness and a proof artifact, not only a
marketing asset.** This is a distinct axis from the three content tiers: same
engine, but the output is evidence rather than promo.

Use it when someone says a fix is "marked done but still broken". Two questions
need answering for each item, and one Walkabout spec answers both:

- **`--check` is the verification.** Run the demo's actions WITHOUT recording:
  action-only, role-based locators, fail-loud. It drives the real fix end to
  end on the built and deployed app, and throws if a step can't resolve. That
  proves the fix is reachable and works on the user-visible surface, not merely
  that unit tests pass and the file merged. It directly catches the
  `test-pass-vs-surface-live` failure mode (green plus merged plus deployed,
  but the changed component isn't on any reachable route, or the user is being
  served a stale bundle). Pair it with a DB-state assertion for mutation flows:
  after the cancel/uncancel demo, assert the record is back to its
  first state.
- **The recorded clip is the proof.** Narrated, it's the artifact you hand QA
  or the client: "here's the fix working, on prod, today". In a trust-repair
  situation a showable 30-second clip beats any amount of "it's fixed, honest".
- **Audit your OWN proof before you share it.** The clip is only evidence if it
  actually shows the fix — so the agent that records is also the agent that
  checks: extract frames at the cue offsets (`ffmpeg -ss N -frames:v 1`), look
  at them with a vision model (right page? the changed thing visibly changed?),
  `volumedetect` a narration window. Only post if it passes. This catches the
  embarrassing failure where the action didn't land, the page didn't scroll to
  the subject, or the "fixed" surface is unchanged — a misleading proof is worse
  than none.
- **Pick the medium for the change — video isn't always the strongest proof.**
  Video wins for multi-step FLOWS (do X, then Y, then the result appears). But a
  SUBTLE VISUAL DIFF — a hover-cursor colour, a 1px legend shift, a tooltip
  restyle — is proven far better by a **before/after still pair** (old vs new,
  same frame) than by a clip, where the eye has nothing to compare against and
  the subtlety is lost in motion. Lived on a Recharts-charted analytics
  dashboard: a hover-cursor fix read crisply as two stills and weakly as a 40s video. Reach for the demo
  recorder when there's a journey to show; reach for paired stills when the
  delta is small and static. Same auth + Playwright harness produces both
  (`page.screenshot()` after a hover/scroll).

One spec, both jobs: a regression check that fails the build if the journey
breaks, and a shareable proof you attach to the ticket or send to the client.
`--check` plus a DB-state assertion separates "live, but the user is seeing a
stale cache" from "never built". Evidence closes an argument that assertions
can't.

Wrinkles worth banking:

- **Record-mode races multi-dialog mutation flows.** In `--check` the harness
  awaits each action in sequence, so it's safe. In RECORD mode actions fire on
  the narration's measured offsets, so a step that opens a second dialog can
  fire before the first has closed. Guard it: `await dialog.waitFor({ state:
  'detached' })` inside the segment's `do` before the next action (and give the
  narration room to breathe). The cancel-then-uncancel demo needed this;
  `--check` of the same spec did not.
- **A PII-safe target is mandatory for real-data apps.** Where an app holds
  people's records, recording and verifying run against a LOCAL seeded build (same
  code as prod) or a seeded test login, never production data. The
  verification is still valid because the code is identical; the camera and the
  cleanup never touch a real record. Use the app's own test-auth/seed path and
  a fixed demo record.
- **better-auth cookie apps**: capture a Playwright `storageState` once (sign in
  as the seeded test user, save the session JSON, gitignore it) and reuse it for
  headless `--check` and record runs. OAuth apps work the same way.
- **If the app has a token-gated test-signin endpoint, mint the storageState
  headlessly — no human sign-in at all.** Many apps expose a prod-gated
  `POST /api/test/signin` (header token + an allow-listed test email) that
  returns a session token in its JSON body. A ~40-line `make-auth-state.mjs`
  (template in this repo) POSTs to it, then writes the token into a Playwright
  `storageState` as an `httpOnly` cookie — which Playwright CAN set, unlike
  in-page JS. Now auth-state regenerates on demand (sessions expire; a manual
  sign-in every few hours doesn't survive an autonomous loop), and the same
  recipe drives the CF Browser-Rendering screenshot path too. Bonus: seed a
  `localStorage` flag in the storageState `origins` to **suppress the app's own
  first-run onboarding/tour offer**, so it doesn't clutter the recording
  (`origins: [{ origin, localStorage: [{ name: 'app:tour', value: 'done' }] }]`).
  Proven on a Cloudflare Workers BI app (test-signin → storageState, role-scoped).
- **Sharing the clip to Google Chat**: set the MIME type on upload (`curl -F
  "file=@clip.mp4;type=video/mp4"`) or Chat stores it as
  `application/octet-stream` and shows a dead, un-playable file instead of an
  inline video preview. (Filed upstream for an auto-detect fix; the explicit
  type is the stopgap.)

## Gate the proof: blind-audit the clip before you trust it

The verification use above hands you a clip and calls it proof. But a clip is
only proof if its pixels actually show the claimed outcome — and a clip that
*looks* like a demo is not the same as a clip that *shows the thing happening*.
A recording can run against a build where the fix isn't applied, land on the
wrong screen, or end on a state that quietly contradicts its own narration. A
proof artifact therefore needs its own verification before anyone trusts it or
forwards it to a reviewer.

The gate: before the clip is shared, run a **blind audit**. Hand an independent
reviewer — a fresh agent with no access to the code, told only the CLAIM the
clip is supposed to demonstrate — the video and nothing else. It samples frames
across the duration, reads them, and judges whether the pixels support the FULL
claim end to end. Default verdict is FAIL; it passes only if it can cite the
frames that show the whole claim. Skeptical by construction: a claim of
"blocked" that ends on a success page fails on sight.

This has teeth — verified, not assumed. In a blind two-clip test the auditor
PASSED a clip whose claim was true (a single control completing a multi-step
action and then reversing it: progress shown going empty → complete → reopen →
empty, frame by frame) and FAILED a clip handed a deliberately FALSE claim
("submission is now blocked") because the clip's terminal frame was a
success/confirmation page — the exact state the claim said should not be
reached. It caught the contradiction on the final frame without being told
which clip was which.

Trust a proof only when **three independent things agree**:

1. **The journey shows precondition → action → outcome** — not just the
   outcome (see weakness 1).
2. **The harness asserts the real state** — `--check` plus a state/DB
   assertion, so the backend actually did the thing.
3. **The blind audit confirms the pixels match the claim**, including the final
   frame.

Belt, braces, and an independent skeptic. Where the audit is weak — and how to
cover each (these are what keep the gate honest rather than theatre):

- **An audit reads outcomes, not preconditions.** It can confirm "ended on the
  success page" but cannot, on its own, confirm the SETUP matched the claim —
  that the required field was actually left blank, that submit was actually
  pressed. A clip could skip the controlled condition entirely and be judged
  only on its ending. Fix: put the precondition ON CAMERA. Show the empty field
  and the deliberate submit click, so the audit sees the condition, not just the
  result.
- **Proving the ABSENCE of a transient state needs dense sampling.** A
  validation flash under a second can fall between evenly-spaced frames, so "I
  didn't see an error" is weak evidence. Always sample the final second, and
  prefer positive evidence ("I saw the blocked state") over negative ("no error
  appeared"). For the absent-state half of a claim, lean on the harness
  assertion, not the pixels.
- **Pixels verify what the VIDEO shows, not what the SYSTEM did.** A front-end
  can paint a state the backend never committed; the camera can't tell a real
  app from a mock. The audit therefore complements, never replaces, the state
  assertion in piece 2. Run both.

The payoff: a reviewer or stakeholder watches a short, already-verified clip and
signs off, instead of re-checking by hand and hoping. The handoff flips from
"it's fixed, please re-test" to "it's fixed, here's the two-minute proof I've
already audited". And because the journey resolves role-based locators, the same
artifact is still an accessibility check for free.

Banked 2026-06-15 from a blind two-clip discrimination test (one true claim, one
planted-false): the gate passed the true clip and caught the false one on its
terminal frame.

## Lineage — what the predecessors taught

Two earlier Jezweb skills attempted narrated demo videos and were retired in
favour of Walkabout (removed from the skills repos 2026-06-11):

- **walkthrough-video** (Remotion): screenshot slideshows with transitions.
  Heavyweight render pipeline for something worse than the real app moving.
- **product-video** (ClawHQ era): real recordings, two-voice narration, and
  hand-placed timestamped audio that needed an overlap-validation phase and
  2–3 AI critique rounds to stay coherent. Its structural flaw is Walkabout's
  founding principle: timings must come FROM the TTS alignment, so sync is
  correct by construction, not validated after.

Worth keeping from product-video: the **AI critique loop** — feed the
rendered video (or extracted frames) to a vision model and iterate until it
scores well. Walkabout's frame-extraction verification is the lightweight
version; for high-stakes final cuts, a critique round is a sensible optional
polish step. Two-voice narration is also possible later (generate two
timestamped tracks, interleave segments — never overlapping).

## Recording the PHONE side of an offline-first PWA (earned 2026-08-22)

Demo clips of a field-capture PWA at phone viewport, as a real signed-in
operator, fully headless. Four lessons that each cost a re-take:

1. **Bootstrap the session straight into IndexedDB, and unregister service
   workers in the same breath.** Typing a login credential into a field on
   camera is wrong twice (it films a credential, and login isn't the story),
   so the recorder writes the session object into the app's own IDB meta
   store before first load. And a precached SW serves YESTERDAY'S bundle —
   the verification trap, except now it's on film. Both live in the
   recorder's sign-in hook, keyed per-demo (`session: 'field'`).
2. **Give headless Chrome a believable camera.** A scanner UI's honest
   "camera not available — type the code" fallback reads as an ERROR on
   film while the narration says "they scan the sticker". Launch with
   `--use-fake-device-for-media-stream` +
   `--use-file-for-fake-video-capture=<y4m>` where the y4m is ffmpeg-looped
   from a real photo of the thing being scanned — the viewfinder then shows
   a believable scene under the scan reticle. y4m is uncompressed (tens of
   MB): generate into the OS temp dir on demand, never commit one.
3. **Strip the AI-verdict path from the demo fixture, and fake the
   geolocation.** Headless conditions (no GPS, a photo of the wrong thing)
   land in the app's fail-closed review path BY DESIGN — and a clip
   narrating success while the screen says "flagged" teaches the wrong
   thing. The demo project's config drops the verdict layer (record-only),
   and the context gets `geolocation` + permission so location-aware UI
   doesn't warn on camera. The claim the clip makes shrinks to match.
4. **Demos that WRITE need seed / reset / cleanup as scripts, and cleanup's
   last act is printing the audit log for the recording window.** Takes are
   not idempotent when a capture mutates state (a visited flag flips the
   confirm button's label, and the second take's locator misses) — reset
   between takes. Collect blob-store keys BEFORE deleting the rows that are
   their only pointers, or the bytes orphan forever. And the audit printout
   is not ceremony: on its first run it caught a fixture the take sequence
   had published and left live. Stamp the audit window at the START of
   seeding, or setup rows fall outside it.

## Lessons from the apps that use it

What each kind of app taught. No app is named here, and none should be: describe
the shape, never whose it was.

**Any app**

- **Draw the spotlight on a FIXED overlay, never a `::after` on the target.**
  The element-attached ring (`inset: 0`) slices through content flush with the
  box edge, its breathing shadow crowds the margins, and a `display: contents`
  anchor has NO rect at all, so the halo silently draws nowhere. The overlay
  tracks the target's `getBoundingClientRect` via rAF, outset ~6px,
  radius-matched (`computed borderRadius + outset`). ONE clean 2px travelling
  line reads best: no glow band, no scrim.
- **A cue's anchor must EXIST when narrated.** A step that narrates content
  living in sub-tabs or accordions points at elements not in the DOM, so the
  voice describes things the screen never shows. Split such steps so each
  sub-surface is its own step, and make the sub-state URL-drivable
  (`?tab=config&sub=people`) so the tour reaches it by navigation.
  `onStepPage` strips query strings, so sub-tab navigation doesn't read as
  wandering.
- **Data-gated anchors need an empty-state twin.** Table anchors only render
  when rows exist, so an empty view loses the spotlight on that step. Mirror
  the SAME `data-tour` value onto the empty-state card: the cue selector then
  matches whichever branch renders.
- **Hide the tour OFFER card below `md`.** On phones it sits on top of an
  already-tight layout; keep the tour reachable via its `?tour` deep link.
- **`onStepPage(pathname, stepPath)` should prefix-match, not exact-match.**
  An exact match never registers "arrived" on a self-redirecting index route
  (`/dashboard/chat → /chat/{uuid}`), so the wander guard misbehaves there.
  `pathname === stepPath || pathname.startsWith(stepPath + '/')` fixes it, and
  clicking into a detail within the same section no longer trips the pause.
- **Read the COMPUTED `--primary`, not the first `grep` hit.** A later override
  can change it. Keying the halo off `var(--primary)` is right either way. To
  settle "is it the right colour?", read `getComputedStyle(el)
  .getPropertyValue('--tour-ring')` in a headless page.
- **Same-path consecutive steps need a runtime path token.** When several steps
  live on one detail page, the tour can't know a real record id at build time.
  Resolve a `:id`-style token ONCE at tour start (fetch the most recent record,
  best-effort) and hold it in a ref so the narrate effect's deps stay `[i]`
  only. With no record, fall back to the list page so the tour never dead-ends.
- **Guard `localStorage` in the seen/mark helpers.** The tour mounts in the app
  shell, and a unit-test harness doesn't always stub a full `Storage`. Wrap
  both in try/catch: the shell must never crash because a stub lacks `getItem`.
- **No footer?** Restart from a context provider, a command-palette action or a
  window event, plus a "Take the tour" button on the how-it-works page.
- **Audio generator: selective regen needs a cue MERGE.** Regenerating one
  step's audio without merging into the existing `cues.gen.ts` deletes every
  other step's cues.

**Per-tenant branding:** where `--primary` is set at runtime for each tenant,
the `--primary`-keyed halo paints each tenant's colour with no tour edits.

**Desktop apps with tabs and no router**

- Tabs swap in cleanly: `step.tab` + the raw `setTab` setter replace
  `step.path`/navigate; wander detection compares a `tab` prop against
  `step.tab` with the same `arrivedRef` trick (exact match is right for tabs).
  `?tour=N` still earns its place: the recorder and headless tests enter
  through it on the web build.
- **Capture and recording apps need a recording-safety close.** Dismiss the
  tour the moment capture starts, or the narration leaks into the user's take.
- **A desktop app can record its own demo through its web build:** `vite
  preview` plus a stub for the native calls, and `record-tour.mjs` works
  unchanged.

**Testing the timing without playback:** patch `window.Audio` in an init script
(a constructor wrapper pushes instances to `window.__AUDIOS__`, `play()` returns
a resolved promise). Tests then seek `currentTime` to assert the spotlight MOVES
and dispatch `ended` to assert auto-advance.

**Recording and headless checks**

- **Seed, record, clean up.** Where data belongs to a user and there is no
  sample data, seed a few demo records before recording and remove them after.
  Seed through the signed-in browser `context.request`, AFTER `addCookies`.
- **No safe sign-in for automation on the live app? Verify locally.** Don't add
  a production bypass to record a tour. Migrate and seed a local database, sign
  in as a local test user, and drive Playwright with a REAL `.click()` on Start
  (the trusted gesture that grants autoplay). It proves the same mechanics.
- **Parameterise the recorder per tour,** so one script records them all.
- **An offline beat films well:** fire `context.setOffline(true)` on a narration
  cue and release it two segments later, so the queue visibly drains on camera.
- **After a rebrand, re-record in one command.** Visual change, re-run the
  script, fresh on-brand video.

**A family of apps from one starter:** once three or more use the pattern, ship
it as a module in the starter instead of transplanting it per app. A step can
carry an optional `feature` flag and drop out when that module is off; key the
audio by filename so the rest never misaligns. The Guide can reuse the starter's
own fast model role and rate limiter.

**Sites generated by a builder (WordPress, multi-page)**

- **The build can EMIT the tour:** project the sitemap, section copy and brand
  voice into a tour config and a grounded guide. Emit the cheap config every
  build; make the voice render an opt-in owner action (cost control).
- **No framework needed:** a ~500-line vanilla-JS port (DOM + `<audio>` + cues
  JSON) does the job.
- **Real pages, not an SPA:** keep tour state in `sessionStorage` and resume on
  each page load. Cross-page auto-advance loses the autoplay gesture, so Safari
  opens step 2+ paused until one tap. Degrade gracefully: open paused, with the
  play button visible. Anchors can resolve at runtime (cue `slug-k` → the k-th
  top-level content section).
- **Leave it ready but off,** and let the owner turn it on.

## Where it's going next

- **Vanilla-JS embed for any site:** a standalone `<script>`-tag embed, the same
  runtime pointed at a hosted config.
- **Answers that can navigate**: teach the ask-agent to return an optional
  action with its answer (`navigate:/runs` or `tour:3`), rendered as a
  "Show me" button. Conversation-driven navigation without an agent
  free-driving the UI — see the design call below.

## Design call: guided tour + grounded Q&A, not a free-driving agent

Considered (Jez, FieldProof 2026-06-11): a chattable agent that converses
AND navigates the app itself, like the jezweb.com site agent. The split that
holds: on a **marketing/demo surface** (jezweb.com, client WP sites),
showmanship IS the job — a conversational agent driving the page is the
product demo. In a **working tool**, users want to do, not watch; an agent
animating their UI gets old after the first wow. The work-tool shape is:
tour (watch mode, hands-free) + ask-agent (answers grounded in the app
guide) + "Show me" actions on answers (the agent can take you somewhere,
once, on request — `?tour=N` and `navigate:` are the primitives). That
keeps the wow for the surfaces where wow converts.
