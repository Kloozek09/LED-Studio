# Camera mapping: the test bench

`studio/js/mapper.js` works out where the parts of a light are from film of it: the light flashes a short code, a
camera films it from one place (a flat map) or from several places round it (a 3D map). These tools try it on
pretend lights filmed by a pretend camera, where the truth is known. None of them talks to a real light or camera,
and none is part of LED Studio as it runs. The film tests use a recent version of Node. The device selection
tests use Python 3 with its standard library.

| Tool | What it does |
| --- | --- |
| `python tools/mapper/targets.py` | Tests device and scene selection, grouped LEDs, setup changes and saving a device map without moving its neighbors. |
| `node tools/mapper/bench.mjs all` | Every case; exits 1 if any falls short of its mark. `geometry`, `flat` or `round` runs one group; `seeds=5` tries each case five times; `only=tree` picks cases by name. |
| `node tools/mapper/stress.mjs` | One difficulty at a time (shake, grain, distance, glare, reflections, slow cameras, a late light), turned up until the reader fails. |
| `node tools/mapper/look.mjs curtain 100 rough 2` | One film, closely: how each frame was steadied against what the camera really did, and which parts came out wrong. |
| `node tools/mapper/walk.mjs dome 80 phone 4 90 1` | One walk round a light, closely: each film, the cameras the answer found, the error. |
| `node tools/mapper/lit.mjs scene=tree parts=200 seeds=10 size=2` | Passes filmed as real ones are: a lit, cluttered room, hand-held, the film cut and the reader told when the code is due, as the phone does it. `reader=tools/mapper/saved/...` reads with another copy of the mapper, to set one against another. |
| `node tools/mapper/steady.mjs map-passes` | Real passes kept by the server: the 3D map from the first 2, 3, 4... of each session, how well it fits, how long it took, how far lights moved from one map to the next. `solver=tools/mapper/saved/...` for another copy of the mapper. |
| `node tools/mapper/recording.mjs` | Tests missing recorder events, stalled playback, cleanup and retrying the same film without flashing twice. |

`sim.mjs` holds the pretend lights (a strip round a window, lights along the eaves, a curtain, bulbs over a patio, a
net over a shrub, a string up a tree, a cone tree of wire, a string round a bush) and the pretend camera, which adds
what a real phone does: blur and glare round each LED, grain, a wandering hand, exposure that breathes, frames caught
half way through a change, a light that answers late, a reflection in wet ground, a street lamp, a television and a
passing car, and the far side of a solid thing hidden by it. Three cameras are built in: `EASY` (a tripod in the
dark), `PHONE` (an ordinary hand-held phone) and `ROUGH` (a shaky hand, a slow camera, everything in shot).

## How the mapping works

1. **The code.** Every part of the light has a number. In each step, the parts whose number has a given bit set are
   lit; in the next step, exactly the others. A pixel that is brighter in a step than in its opposite has that bit
   set, and the bits spell the number. Half the light is lit in every step, which keeps a phone's exposure steady,
   and 100 parts need only 14 steps (about 10 seconds). Before the code comes on, off, on, off, by which the film is
   lined up with the steps whenever the camera was started.
2. **Reading a film** (`readFilm`). Find the pixels that flash; line the film up with the steps; steady the frames
   against the hand (whatever is lit in a step is lit in the all-on picture, so a frame is slid to where none of its
   light falls where that picture is dark); keep only the pixels that follow the on, off, on, off (a television does
   not); read each pixel's number; gather each number's bright pixels into the part's place in the picture.
3. **One place: a flat map** (`flatMap`). The picture is the map.
4. **Several places: a 3D map** (`solve3d`). The same part seen from different places gives lines of sight that
   meet where the part is. Where the camera stood each time is not known, so every sensible guess at how the person
   walked round is tried, each is refined until cameras and parts agree with what was seen, and the best is kept;
   or, where the passes share enough lights to check each other, the answer is built up pass by pass (see "From
   passes to a 3D map" below). A part seen from one place only is put along its own line of sight.

## What the bench measured (December 2026, pretend lights only)

Reading one film, in pixels of a picture 480 wide (three films a case):

| Camera | Parts found, of those in view | Usual miss | Parts badly out |
| --- | --- | --- | --- |
| Tripod in the dark | 100% | 0.2 px | none |
| Ordinary hand-held phone | 95 to 100% | 0.2 to 0.6 px (1.1 px for a part as long as a curtain's drop) | 0 to 4 in 100 |
| Rough (shaky, slow, a television, a car and a reflection in shot) | 85 to 100% | 0.2 to 0.9 px | up to 10 in 100 |

A 3D map from walking round, as a share of the light's size:

| Light | Places filmed from | Usual error | Parts within 5% |
| --- | --- | --- | --- |
| String up a tree (100 parts) | 4, a quarter turn apart | 0.6% | 97% |
| String up a tree | 6 | 0.3% (0.5% with the rough camera) | 99 to 100% |
| String round a bush (40 parts) | 5 | 0.7% (0.9% rough) | 98 to 100% |
| Net over a shrub (80 parts, far side hidden) | 4 | 1.5% (1.7% rough) | 75% |
| Net over a shrub | 6 | 0.6% | 83% |
| Bulbs over a patio (15 parts), from one side | 3 | 2.0% | 100% |
| Cone tree of wire (see-through) | 4 | 2.4% | 73% |

Where the reader stops coping (`stress.mjs`; the first figure is fine, the second fails):

| Difficulty | Copes with | Fails at |
| --- | --- | --- |
| Hand shake | 2.5 px of wander (in a 480 px picture) | 4 to 6 px |
| Film grain | 20 of 255 | 30 on a dense light |
| The light small in the picture | a strip at a third of the picture's width | a strip at a fifth; a dense string at half |
| Out of focus | LEDs 4 px across on a strip | 6 px; a dense light at 2.5 px |
| Glare round LEDs, white-out | twice ordinary on a dense light, far more on a strip | a dense light at five times |
| Dim light | a fifth of ordinary brightness on a strip | a tenth; a dense light at a fifth |
| Camera speed | 10 to 60 frames a second | (none found) |
| Light answering late, unevenly | 0.3 s | 0.4 s (nearly a whole step) |
| Light fading between steps | 0.3 s | (none found) |
| Reflection in the ground, television, passing car | all tried | (none found) |

Known limits: a cone of wire is seen straight through, so LEDs on its far side sit behind LEDs on its near side and
about a fifth of its parts cannot be told apart in any one film; a solid thing filmed from three places has most of
its parts seen from one place only, and their depth is then a guess; nothing here has been filmed with a real
camera yet.

## What to tell a person filming

- Stand so the whole light is in the picture, and keep the phone as still as you can for the ten seconds.
- For a 3D map film from at least four places round the light (six for a solid thing such as a shrub), moving the
  same way each time. Telling the solver which way you moved (`way`) rules out a mirror image, which can otherwise
  come out when the light is small in the picture.
- Two places are not enough to tell how far round you moved; say so (`turn`), or film from a third.

## Where it runs for real: the mobile view

The mapping screen is in the mobile view, not in LED Studio: "Timers and more" > "Map the lights with this phone's
camera" (`mapview.js`, fetched only when asked for). It needs the camera, and a phone hands a page its camera only
over a secure connection, so the server also answers on a secure port with a certificate it makes for itself
(`secure.py`; the Remote's port + 363, so 8443 beside 8080; `--secure-port` to choose, 0 for none). The first visit
from each phone shows a "not private" warning to tap through, because no phone can know a home-made certificate.

What the server does for it (`engine.py`, "mapping the lights with a camera"): says what the scene's parts are
(`GET api/map`), flashes the steps the page sends, each for as long as it says (`POST api/map/flash`; whatever was
playing stops and comes back afterwards), and keeps the finished map (`POST api/map/save`; the map it replaces is
backed up like any other).

(While it was being made, a server started in a test mode had pretend lights and the screen a pretend camera,
`sim.mjs` itself, to try the whole path without a real light. Both were taken out before release.)

## Several passes, one flat map

One film seldom catches all of a light of an odd shape, or one partly behind something. So the screen takes
passes: after each it says how many lights are found so far, and "Do another pass" films again from wherever shows
the rest. For a flat map the passes are put together by `stackViews` (mapper.js): the first pass's picture is the
map; a light it found stays exactly where it found it; a later pass adds only lights not placed yet, carried
across by the lights it shares with the map (first the one squeeze and tilt that fits them all, which is exact for
a flat light, then what the shared lights nearest by are still off by). A pass that shares fewer than four lights
with the rest cannot be laid against them and is left out of the flat map (it still counts for a 3D one).

`node stack.mjs` tries it on pretend films, with a stretch of the wire missing from each. Measured (three seeds,
phone-like films, against the first film's own reading of the lights taken out of it): lights the first pass found
never moved; added lights were usually 0.3 to 2 px off in a 480 px picture, the worst one in twenty 1 to 10 px.
Two things make it worse: little shared between passes with the new lights far beyond the shared ones (eaves with
40% of the run beyond: 2.6 px usual, 13 px worst), and a light with real depth filmed from places far apart
(bulbs over a patio: 16 px), which is what the 3D map is for.

The camera's picture stays in the page from the moment the camera starts (shown or hidden, never taken out): a
phone stops a video that leaves the page, which froze the picture after the first film when this was first tried
on a real phone.

## Flashing in colors

`flashPlan(parts, { color: true })`: each step shows every light in one of eight colors, red, green and blue each
carrying one bit of its number, so 600 lights take 4 steps and their opposites in place of 10: about 7 seconds
of flashing in place of 12.5, and that much less time for the hand to drift. The film is then kept in colors and
read color by color. On pretend films it reads as well as white, at full brightness and at 40%
(`node bench.mjs flat color=1 level=0.4`), and it reads on real ones. The mapping screen flashes in colors, at a
brightness the person sets.

## What the phone sends

The film never leaves the phone. Each kept pass sends what it came to (`api/map/pass`: where in the picture each
light was found and how surely, in numbers; about 5 to 60 KB), kept in `map-passes/` beside the scene's
files. `node passes.mjs [out=<folder>] <pass.json> ...` works the map out again from them. A pass that could not
be read sends why, in numbers too: what the reader went by (`trace`) and how bright each frame was.

## What real films taught

Everything above was first worked out on pretend films. Real ones, taken with a phone in the hand of a string of
several hundred lights in a lit room, were harder in ways the pretend camera had not thought of. What they showed,
and what was changed for each:

**Reading a film**

- **Which sightings to believe.** Two films of the same lights are tied by one rule (`agreeing` in mapper.js: the
  rule most shared lights keep, found by trying eight at a time). A light that breaks it was misread in one film
  or the other. `checkViews` sorts every light by it: not found, found but not agreed, agreed by two films. That
  is what the screen shows as red, yellow and green.
- **A looser reader.** With that check to catch misreadings, the reader lets fainter and less certain lights
  through (`sureFrom` 0.05, `faint` 0.02), and finds half as many again. The bench is no worse for it.
- **The hand is followed.** A hand does not only tremble: over a film it sinks or swings on, further than the
  reader used to look. Each frame is now looked for round where the frame before it was found (`follow`), as far
  in all as a sixth of the picture. Where that looks to have gone astray (nothing read, or the picture followed
  further than a hand moves), the film is read a second time without it and whichever finds more is kept.
- **The bar for "the code is in this film"** was set too high on pretend films (0.7). A real film read rightly
  can follow the code at 0.57; a film with a piece of the code missing scores 0.1 or less. The bar is 0.45.
- **The film holds the flashing and nothing else.** It used to run on after the code while the person, seeing
  the lights go out, lowered the phone. The film now stops 0.3 s after the last white flash (`plan.filmed`; the
  dark step after it is `spare`), the phone buzzes, and the camera's picture leaves the screen. A pass begins
  with 3, 2, 1 over the camera's picture.

**The code the lights flash**

- **Whole sections blinked as one** when the numbers ran in the order of the wire, whose upper bits are the same
  for long stretches; mixed up with nothing in common between neighbors, a pixel that sees one light in one step
  and its neighbor in the next reads some third light anywhere on the string. Now (`walked`) neighbors differ in
  one bit, so such a pixel reads one of the two; the bits take turns, so none stays the same for more than a
  couple of dozen lights; and there are at least twice as many numbers as lights, so most misreadings are
  nobody's number and are dropped.

**Taking the film**

- **Five pictures a second.** Each frame used to be copied out of the live camera into a canvas and read back on
  the page's own thread while the lights flashed, which holds a warm phone to a few frames a second whatever its
  camera can do. The film is now a recording (`recordClip`: MediaRecorder, the phone's own encoder, nothing done
  to each frame while it runs), and its frames are read out afterwards (`clipFrames`: played back, held still on
  each frame wanted, each with its own time in the film). The recording is held in memory only and let go when
  its frames have been taken. If playback stalls, the phone tries the same film once more. Taking frames live
  is the fallback for a browser that cannot record, or a choice for one pass after recording or playback fails.
- **The progress display got into the film.** With the lights showing red, yellow and green between passes, each
  film began with every light lit, where the reader takes whatever is before the code for dark. The page asks
  for a full second of dark before the code (`lead`) and takes no frames from before that dark.
- **A phone goes on using the page it loaded days ago.** The mapping screen and the reader are fetched afresh
  each time the screen is opened, and name their build in what they send.

**Lining the film up with the code**

Most real passes that failed had been lined up with the code at the wrong moment, 0.3 to 1 s from where it was.
In colors the code is as bright in one step as in the next, so all there is to go by is the white flashes at
either end. The reader went by the pixels that swing most, which in the dark are the lights; in a lit room a
moving hand makes the edges of everything swing as much. But the code is plain to see in how bright the whole
picture is from frame to frame, and the page knows when it asked for the code. So:

- the page tells the reader when the code was asked for (`expect`). Lights begin a little after that, 0.02 to
  0.27 s in the passes measured and 0.18 s as a rule, never before. The start is looked for from 0.15 s before
  to 0.5 s after;
- it is looked for three ways: by the whole picture's brightness with its slow changes taken out, by the pixels
  that swing most, and failing both at the usual 0.18 s after it was asked for;
- each is put to the test in turn, and the first that is plainly right is taken: it shows plenty of the light's
  own pixels (on in every all-on step, off in every all-off one: thousands for a right start, a few dozen for a
  wrong one), the film then follows the code well, and it is not lined up at the very edge of the search;
- the moment the phone notes is the moment the server's answer reaches it, so over a slow connection the code
  began sooner than noted: if nothing near the noted moment is plainly right, the code is looked for once more
  from 0.7 s before to 0.9 s after. `lit.mjs answer=0.7` films that.

A pretend room (`LIT` in sim.mjs: bright, full of hard-edged things, walls that take up the lights' glow, a hand
that wanders and sinks) could not be made to fool the old line-up the way real ones did: what it is in a real
film that leads the swinging pixels astray is not known. That change rests on the brightness numbers real failed
passes sent, not on a pretend film that fails without it.

**From passes to a 3D map**

- **The map's depth ran the wrong way.** The mapper counted depth towards the camera; in LED Studio's maps it
  grows away from the viewer (a light at the front has the smaller z). So a 3D map was drawn as a mirror image.
  `toLayout` turns depth round as it makes the map. (For a while a "mirror" button swapped left and right
  instead, which gave the right shape facing backwards and made flat maps truly mirrored. It is gone.)
- **Each round of `agree` took minutes** for a few hundred lights, solving one table of every camera and every
  point against every other. Each point is now worked out of the table on its own first, as is usual for this
  sum, leaving a small table for the cameras: under a second for the same answer.
- **Maps changed from one pass to the next.** `solve3d` guessed how the person had walked (in a ring, so far
  round each time), put the cameras there, and let everything settle at once. A person in a room goes wherever
  shows the lights, and the settling then ends somewhere else as often as not: lights moved by a tenth of the
  map's size and more when a pass was added. The answer is now built up pass by pass (`buildUp`): the two passes
  that place most lights well between them are taken first (`standings`); each other pass is then placed by the
  placed lights it sees, wherever it was taken from (`resect`); the lights it adds are placed; all is settled a
  little. Maps then move by a thousandth of their size from one pass to the next. A pass that cannot be placed
  is left out and said to be. Where two passes place fewer than forty lights between them (a light of few
  parts), the guess-and-settle way is kept: it serves those better.
- **A pass could be placed on the wrong side of the lights.** A pass is placed by the placed lights it sees,
  and those are often a narrow patch, nearly flat. A flat patch looks the same from two places, one each side of
  it; working a place out straight from six points cannot be done when the points are flat, and settling from
  where another camera stood ends on whichever side that camera was. On a pretend tree filmed from six places
  that put three cameras beside the first one where they belonged on the far side, with what was seen still
  fitting to 0.6 of a pixel: lights out by 19% of the tree's size. Now, for each place found, the place that
  mirrors it in the patch is made too, and the one is taken that accounts for most of the pass's sightings, the
  lights not yet placed among them. The same tree: out by 0.3%.
- **The lens is not known.** Phones differ widely (one came out at half the picture's longer side, about 90
  degrees across, where the solver had started from 0.78), and two passes alone hardly say what it is. The
  answer is built from three lenses in turn (0.72, 1.0, 0.5) and the best kept, and the lens is remembered on
  the phone once four passes have agreed on it (`lensHint`).
- **Lights seen from one place only.** Where passes check each other, a light seen in one pass alone was
  believed only if its line of sight passed near the straight run between the placed lights either side of it
  on the wire. Where a whole stretch of the wire is seen from one place (the side of a solid thing only one pass
  faces), that run cuts through the thing, and none of the stretch was placed. Such a light is now also believed
  if it sits beside a wire-neighbor in its own pass's picture (a misreading lands anywhere, not beside its
  neighbors), and is put on its own line of sight, as far off as the wire is there going by the placed lights
  either side. (Taking that distance from whatever is beside it in the picture did better on a pretend dome and
  worse on a real string, where near strands hang in front of far ones.) A pretend dome from three places: 91%
  of its parts placed where it was 57%.
- **Filmed from one place.** When every pass is filmed from about the same place there is nothing to tell depth
  by, and the map's depth changes with every pass added. The map's screen says so, and to move round the lights
  between passes.

The mapper as it stood before the last round of these changes is kept whole in
`tools/mapper/saved/mapper-2026-12-10-before-improvements.js`; `lit.mjs` and `steady.mjs` take it by name, so the
two can be set against each other.

## The film is never kept

The film of a pass is held in the phone's memory while it is being taken, read there the moment the flashing
stops, and let go at once: the places of the lights are all that is left of it. No film is sent to the server,
and the server has nothing that would take one; nor is any picture. So what goes wrong with a real film has to
be worked out from the numbers the phone sends of each pass (`map-passes/`, read by `passes.mjs`) and from the
bench.

## The camera's full size

The phone films as large as its camera gives (full HD is asked for), as far as its memory can hold a film of that
size until it is read: thirteen frames a second in place of every frame (the code needs no more), a frame in colors
packed to one and a half values a pixel (`packFrame`: brightness for every pixel, two color values for every square
of four, as cameras pack pictures themselves), and whatever still would not fit filmed a little smaller. The
reader takes any size: what it measured in pixels of a 640-long picture it now measures in `hop`s, and it looks for
a frame's slide hop by hop before putting it right to the pixel.

`node hires.mjs` films pretend lights at 480x270 as the bench does, then at 1440x810 and 1920x1080 with the hand
wandering that many times further, at thirteen frames a second, in colors, packed: the same lights found, as near
or nearer (0.1 to 0.6 px of the small picture), read in 1.2 to 2.3 seconds on a desktop.

Real films, which come at about this size, read as the pretend ones do.
