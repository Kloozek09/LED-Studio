# Camera mapping: the test bench

`studio/js/mapper.js` works out where the parts of a light are from film of it: the light flashes a short code, a
camera films it from one place (a flat map) or from several places round it (a 3D map). These tools try it on
pretend lights filmed by a pretend camera, where the truth is known. None of them talks to a real light or camera,
and none is part of LED Studio as it runs. They need Node (any recent version) and nothing else.

| Tool | What it does |
| --- | --- |
| `node tools/mapper/bench.mjs all` | Every case; exits 1 if any falls short of its mark. `geometry`, `flat` or `round` runs one group; `seeds=5` tries each case five times; `only=tree` picks cases by name. |
| `node tools/mapper/stress.mjs` | One difficulty at a time (shake, grain, distance, glare, reflections, slow cameras, a late light), turned up until the reader fails. |
| `node tools/mapper/look.mjs curtain 100 rough 2` | One film, closely: how each frame was steadied against what the camera really did, and which parts came out wrong. |
| `node tools/mapper/walk.mjs dome 80 phone 4 90 1` | One walk round a light, closely: each film, the cameras the answer found, the error. |
| `node tools/mapper/lit.mjs scene=tree parts=200 seeds=10 size=2` | Passes filmed as the owner's real ones were: a lit, cluttered room, hand-held, the film cut and the reader told when the code is due, as the phone does it. `reader=tools/mapper/saved/...` reads with another copy of the mapper, to set one against another. |
| `node tools/mapper/steady.mjs map-passes` | Real passes kept by the server: the 3D map from the first 2, 3, 4... of each session, how well it fits, how long it took, how far lights moved from one map to the next. `solver=tools/mapper/saved/...` for another copy of the mapper. |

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
   walked round is tried, each is refined until cameras and parts agree with what was seen, and the best is kept. A
   part seen from one place only is put along its line of sight at the depth of the parts beside it in the picture.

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
`sim.mjs` itself, to try the whole path without a real light. Both were taken out on 10 December 2026.)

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
phone stops a video that leaves the page, which froze the picture after the first film in the first live test
(9 December 2026, a 600-light Twinkly string).

## What the first real films taught (9 December 2026)

Three films of a 600-light Twinkly string draped about a lit room, phone in the hand (Samsung browser, 720x1280
camera, filmed at 360x640, 25 to 28 frames a second). The code was found and timed in all three. But the reader
found only 262, 218 and 105 lights, and the 3D map made from them was a tangle. What was changed, each measured on
those same films:

- **Which sightings to believe.** Two films of the same lights are tied by one rule (`agreeing` in mapper.js: the
  rule most shared lights keep, found by trying eight at a time). A light that breaks it was misread in one film
  or the other. Between films 1 and 2, 86% of shared lights kept the rule; film 3, in which the hand drifted 14 px,
  agreed with the others on a third. `checkViews` sorts every light by it: not found, found but not agreed, agreed
  by two films. That is what the screen shows as red, yellow and green.
- **A looser reader.** With that check to catch misreadings, the reader can let fainter and less certain lights
  through (`sureFrom` 0.2 to 0.05, `faint` 0.06 to 0.02): 335, 302 and 200 found, and lights agreed by two films
  up from 136 to 184. The bench is no worse for it.
- **A 3D solver that is not dragged about.** `solve3d` sets aside the sightings another film contradicts, places
  the cameras from the rest, then takes back any set-aside sighting whose line of sight meets another's of the
  same light. A light seen from one place only is believed, where films check each other, only if its line of
  sight passes where the wire has room for it. A light put far outside all the rest is left out.
- **Tried and dropped:** steadying by the room's own edges in place of the lights (the room changes too much as 600
  lights flash), and following a drifting hand from frame to frame (it wanders off). The hand drifting more than
  8 px in a film is still not coped with.

## Flashing in colors

`flashPlan(parts, { color: true })`: each step shows every light in one of eight colors, red, green and blue each
carrying one bit of its number, so 600 lights take 4 steps and their opposites in place of 10: about 7 seconds
of flashing in place of 12.5, and that much less time for the hand to drift. The film is then kept in colors
(`rgb` beside `lum`, at 15 frames a second to keep its size down) and read color by color. On pretend films it
reads as well as white, at full brightness and at 40% (`node bench.mjs flat color=1 level=0.4`). Whether a real
camera, which burns a bright light out to white, reads it as well is not known: the screen offers colors or
white, and full, medium or low brightness, to find out.

## What the phone sends

The film never leaves the phone. Each kept pass sends what it came to (`api/map/pass`: where in the picture each
light was found and how surely, in numbers; about 5 to 60 KB), kept in `map-passes/` beside the scene's
files. `node passes.mjs [out=<folder>] <pass.json> ...` works the map out again from them.

## The second real run (9 December 2026, later)

Five passes of the same 600 lights, now at 1080x1920, in colors, full brightness: 181, 310, 480, 424 and 437
lights found (under half before), 475 agreed by two passes, 491 placed in 3D from two or more places, usually
1.7 px from where they were seen. The map shows the strands hanging and the run along the floor, apart in depth.
Three things came of it:

- **The 3D map took minutes on the phone** (77 s on a desktop), and looked hung. Each round of `agree` solved one
  table of every camera and every point against every other. Now each point is worked out of the table on its own
  first, as is usual for this sum, leaving a small table for the cameras: 0.8 s for the same answer.
- **The flashing looked wrong**: whole sections blinking as one. That was the numbers in the order of the wire,
  whose upper bits are the same for long stretches. They are now mixed up (`mixed` in mapper.js), so every step
  shows each light in a color of its own among neighbors in others, half of everything lit all over, and the room's
  light and the camera's exposure hold still from step to step. Bits are shared out evenly over the steps (ten as
  3, 3, 2, 2), so no step is left with two colors. The bench reads it as well as before. The white flashes before
  and after the colors stay: they are what the film is timed by and steadied on.
- **The owner found the map mirrored.** By the passes' own data it is not: seen from the front it has left and
  right as the first pass's picture has them, and in all five passes the lights it puts further from the camera
  are the smaller and dimmer ones in the picture (`places` in solve3d's answer says where each camera stood). So
  either the phone hands over its picture flipped, or the lights are usually looked at from the other side than
  the first pass was filmed from. The map screen now offers both cures, "Mirror it left to right" (remembered) and
  "Turn it round to face the other way". Which it was is not yet known.
  **It was neither (found 9 December, late): the map's depth ran the wrong way.** The mapper counted depth towards
  the camera; in LED Studio's maps it grows away from the viewer (a light at the front has the smaller z). So a
  3D map was drawn as a mirror image, which is what the owner saw. Swapping left and right, as the mirror button
  did, gave the right shape facing backwards, and made flat maps truly mirrored. `toLayout` now turns depth round
  as it makes the map, and the mirror button, its default and the server's memory of it are gone. Checked on
  pretend lights (a bush, a dome, a tree): drawn as LED Studio draws a map, what was to the right in the first
  pass's picture is to the right, and what was nearer is nearer; before, nearer was further.

The camera's lens came out at 0.49 of the picture's longer side (about 90 degrees across it), much wider than the
0.78 the solver starts from: held at 0.78 the same passes fit three times worse. Phones differ; the solver finds it.

## The third real run (9 December 2026, evening): passes that failed with the lights in plain view

Four passes with the mixed-up colors read 445, 357, 331 and 518 of 600 lights (518 is the most yet from one
pass). Three more flashed and kept nothing, the screen saying so in red. What it said is not known: a pass that
failed sent nothing. Since then:

- **The hand is followed.** Of nine kept passes, four had been steadied by 21 to 26 px, which was as far as the
  reader would look (8 hops). It now looks for each frame round where the frame before it was found (`follow`),
  as far in all as a sixth of the picture. On pretend films with the hand drifting 13% of the picture, lights
  land within a pixel (13 to 100 px out before). On the owner's first drifting film, 374 lights read where 200 did,
  and lights agreed by two of those three films went from 184 to 241.
- **The bar for "the code is in this film" was too high.** That drifting film, read rightly, scores 0.65 for how
  well it follows the code; the bar was 0.7, set on pretend films. A film with a piece of the code missing scores
  0.1 or less. The bar is 0.45.
- **The film holds the flashing and nothing else.** It used to run on for 1.2 s after the code, on top of the
  code's own dark half second at the end, while the person, seeing the lights go out, lowered the phone. Those
  frames placed no lights, but they did count towards which pixels flash and how well the film follows the code.
  The film now stops 0.3 s after the last white flash (`plan.filmed`; the dark step after it is `spare`, and the
  reader does without it), the phone buzzes, and the camera's picture leaves the screen.
- **A pass begins with 3, 2, 1** over the camera's picture, which is larger (the sheet fills the screen).
- **A pass that fails says why to the server**, in numbers and no pictures: the reader's `trace` (frames, how many
  pixels flash, how well the film follows the code before and after steadying, how many pixels are the lights'
  own) and how bright each frame was. `passes.mjs` prints it.

## The fourth real run (9 December 2026, night): five pictures a second

Every pass of this run came in at five frames a second, one every 0.2 s, where the runs before had thirteen. Two
passes read all the same (244 and 353 lights); two found that "no part of the light could be told from the rest"
with the colors plain to see on the screen (11 and 15 pixels passed as the lights' own, of some 80,000 before); one
gave "too few pictures". That is known because a failed pass now says why (`trace`): before, it could only have
been guessed.

The cause was how the film was taken, not the phone, whose camera films 4K at sixty frames a second. Each frame
was copied out of the live camera into a canvas, read back pixel by pixel and packed, on the page's own thread,
while the lights flashed: two million pixels thirteen times a second when all went well, five when it did not.

- **The film is now a recording** (`recordClip` in mapview.js: MediaRecorder, the phone's own encoder, at the
  camera's own rate, with nothing done to each frame while it runs), and **its frames are read out afterwards**
  (`clipFrames`: the recording played back at three times the speed, held still on each frame wanted while it is
  taken, each frame with its own time in the film). How long a frame takes to take no longer matters. Tried in a
  real browser with a pretend camera (a canvas the pretend film is painted into as time passes, handed out as a
  camera's stream): H.264 at 20 Mbit/s, 86 frames read back, 80 of 80 lights found 0.31 px out, the same as
  reading the film directly; as good played back at four times the speed, in 2.7 s. The recording is held in
  memory only and let go when its frames have been taken: the rule that no film is kept stands. Taking frames
  live is the fallback, for a browser that cannot record. **Not yet run on a phone.**
- **The numbers the lights flash were changed again.** Mixed up with nothing in common between neighbors, as
  they were for a day, a pixel that sees one light in one step and its neighbor in the next reads some third
  light anywhere on the string. Lights closer together than the camera can part them (the pretend eaves: under
  2 px apart) came out 18 to 40 px wrong. Now (`walked`) neighbors differ in one bit, so such a pixel reads one
  of the two; the bits take turns, so none stays the same for more than a couple of dozen lights and a step's
  color changes every four lights or so (no sections blinking as one); and there are at least twice as many
  numbers as lights, so most misreadings are nobody's number and are dropped. The same eaves: 60 of 60, 1 to 2 px.
- `flashPlan` can stretch its steps (`stretch`, `slowBy`) for a camera that gives few pictures a second, and
  `packFrame` packs a frame in a third of the time: both for the fallback.

`node footage.mjs <folder>` makes videos of what the pretend camera films (it needs ffmpeg), for watching.

## The fifth real run (9 December 2026, 20:47): the recording works on the phone

Nine passes, every one "recorded, video/mp4;codecs=avc1.640028", about 19 MB each, 62 to 70 frames read back
of 1080x1920. Seven read (321, 337, 389, 308, 291, 239, 348 of 600 lights, at medium brightness); from them 501
lights agreed by two passes, 505 placed in 3D, the next best answer thirty times worse. Two failed with "the
flashing code was not found in the film". What came of it:

- **Where the code begins is now told, not searched for.** The two failures were the search for the code's place
  in the film going wrong: one scored 0.28 against a bar of 0.3; the other put the code half a second before
  the film began, a second and a half out. In colors the code is as bright in one step as the next, so the search
  has only the white flashes at either end to go by, and the camera's exposure breathes. But the page knows when
  it asked the lights to flash and when the recording began: `readFilm`'s `expect` keeps the search to half a
  second before and nine tenths after that, and a faint likeness there is then enough.
- **More frames are read out of the recording**: one every 50 ms of film at twice the speed (it was every 77 ms
  at three times, which gave about 8.5 a second).
- **The lights themselves show how far the mapping has got** (`api/map/show`, `map_show` in engine.py): red for
  a light no pass has found, yellow for one found but not agreed, green for one two passes agree on, held until
  the next pass (whose code takes over), the mapping screen's closing, or four minutes. What was playing before
  the first pass comes back when it is all over.
- **The mirror button said the opposite of what it did** to anyone unsure: "Mirrored left to right: undo" was
  tapped by an owner who wanted it mirrored, and turned it off. It now says "Mirror is ON (left and right
  swapped). Tap to turn it off" or "Mirror is OFF. Tap to swap left and right".

## The sixth real run (9 December 2026, 21:12): the progress display got into the film

The first run with the lights showing red, yellow and green between passes: 376 and 374 lights read, then 87
(steadied by 100 px), then two passes with "the flashing code was not found" (0.08 and 0.13 for how well the film
follows the code, where good films score 0.4 to 0.7 at that stage). The display was the cause. It is still lit
when the next pass's recording begins, so each film now began with every light lit in colors, where the reader
takes whatever is before the code for dark. A pretend film made that way fails the same.

- The page asks for **a full second of dark before the code** (`lead` in `api/map/flash`; it was 0.6 s), and
  **takes no frames out of the recording from before that dark** (`from` in `clipFrames`): the film the reader
  gets begins in the dark, as it always did before the display existed.
- **A second reading** without following the hand, where the first found nothing or followed the picture further
  than a hand moves (4% of it): whichever finds more is kept, and the pass's data says so (`trace.instead`).
- Earlier that evening the phone had gone on using the mapper it loaded hours before, through several fixes:
  the mapper and the reader are now fetched afresh each time the mapping screen is opened, and name their build.

## Maps that changed from one pass to the next (9 December 2026, 21:40)

The owner: one map good, the next bad, one that began well and went wrong as passes were added. Every session
of the evening, solved again from its first two passes, its first three, and so on (seven sessions, 34 passes),
showed it: `solve3d` gave a different answer nearly every time a pass was added. In one session of eight passes
the lights moved by 15% of the room's size between the map from three passes and the map from four, and the last
map had them 36 px, at worst 400, from where the cameras saw them; in another the lens came out at 1.5 where
every good answer has it at 0.49. The reading was sound throughout: the passes agree with each other.

`solve3d` guessed how the person had walked (in a ring, so far round each time), put the cameras there, and let
everything settle at once. Walking round pretend lights that way, it works. A person in a room goes wherever
shows the lights, and the settling then ends somewhere else as often as not.

- **The answer is now built up pass by pass** (`buildUp`), as is usual for this. The two passes that place
  most lights well between them are taken first (the rule that ties their pictures says how the second camera
  stood to the first: `standings`); each other pass is then placed by the placed lights it sees, wherever it was
  taken from (`resect`: straight from six lights at a time, keeping the six most others agree with); the lights it
  adds are placed; all is settled a little. What is placed stays put but for that settling. On the same seven
  sessions: lights move 0.1% of the room's size from one map to the next (5 to 33% before), every map is 1 to 2 px
  from what the cameras saw, the lens 0.49 every time, 540 of 600 lights placed from two or more passes in the
  session of eight.
- **A pass that cannot be placed is left out and said to be** (too few placed lights in it, or it agrees with
  too few of them), where before it dragged the whole map off. The one pass of the evening that read 87 lights
  through a runaway steadying is left out; so is one other.
- **The lens is remembered** on the phone once four passes have agreed on it (`lensHint`): two passes alone
  hardly say what it is, and maps from two and three passes are steadier for being told.
- Where two passes place fewer than forty lights between them (a light of few parts, or one of which each pass
  sees little: the pretend bush, 80 lights, 20 in view), the guess-and-settle way is kept: it serves those better.

## The algorithm gone over (10 December 2026): what the real passes say, and what was changed

The mapper as it stood before this is kept whole in `tools/mapper/saved/mapper-2026-12-10-before-improvements.js`,
and `lit.mjs` and `steady.mjs` take it by name, so the two can be set against each other at any time. Nothing here
was tried on a real light: the owner was away. What stands in for that is the data of the owner's real passes of 9 December (56 are kept, 10 of them failed)
(where each light was found, and for a failed pass how bright each frame was), and pretend films.

**Why real passes failed.** Nine of the ten failed passes kept their numbers. In eight of them the film had been
lined up with the code at the wrong moment, 0.3 to 1 s from where it was (in the five that were told when the
code was asked for, at the very edge of the stretch that was searched); the ninth was lined up rightly and turned
away for too faint a likeness. In the 26 real passes that read, the lights began 0.02 to
0.27 s after the phone asked for them (0.18 s as a rule), never before. And in every failed pass the code is plain
to see in how bright the whole picture is from frame to frame: lined up by that alone, each comes out 0.14 to
0.28 s after it was asked for, just where the lights really begin. What the reader went by instead was the pixels
that swing most, which in the dark are the lights; in the owner's lit room a moving hand makes the edges of
everything swing as much. So now:

- the start is looked for from 0.15 s before the code was asked for to 0.5 s after (it was 0.5 s before to 0.9 s
  after);
- it is looked for three ways, by the whole picture's brightness with its slow changes taken out, by the pixels
  that swing most as before, and failing both at the usual 0.18 s after it was asked for;
- each is put to the test in turn, and the first that shows the light's own pixels (on in every all-on step, off
  in every all-off one) is taken. A right start showed 2,700 to 142,000 of them in the real passes; a wrong one,
  1 to 97.

Two things were put right after that, on a second look. The moment the phone notes is the moment the server's
answer reaches it, so over a slow connection the code began sooner than noted, and the narrower search then
missed it where the wider one had not: if nothing near the noted moment is plainly right, the code is now looked
for once more from 0.7 s before to 0.9 s after. And "plainly right" asks for more than it did (one in a hundred of
the flashing pixels the light's own, the film following the code at 0.6 or better, and not lined up at the very
edge of the search): a start one step out had passed for right on a pretend film whose answer came 0.7 s late.
`lit.mjs answer=0.7` films that; all six such films now read, with the start found to within 0.07 s.

The pretend room could not be made to fool the old line-up the way the real one did (`LIT` in sim.mjs: a bright
room full of hard-edged things, walls that take up the lights' glow, a hand that wanders and sinks): what it is in
a real film that leads the swinging pixels astray is still not known. So this change rests on the real passes'
own brightness numbers, not on a pretend film that fails without it. The bench reads as before with it.

**3D maps that came out wrong on the bench.** `bench.mjs all` had four cases short of their marks. Three were one
fault, in the answer built up film by film: a film is placed by the placed lights it sees, and those are often a
narrow patch of the light, nearly flat. A flat patch looks the same from two places, one each side of it. Working
a place out straight from six points cannot be done when the points are flat, and settling from where another
camera stood ends on whichever side that camera was. On a pretend tree filmed from six places that put three
cameras beside the first one where they belonged on the far side, with what was seen still fitting to 0.6 of a
pixel: lights out by 19% of the tree's size, the worst by 76%. Now, for each place found, the place that mirrors
it in the patch is made too, and of the places that agree with the placed lights about as well, the one is taken
that accounts for most of the film's sightings, the lights not yet placed among them (their lines of sight must
meet those of the films already placed). The same tree: out by 0.3%, the worst by 0.7%. The answer is also built
from three lenses in turn (0.72, 1.0, 0.5 of the picture's long side) and the best kept, since two films alone
hardly say what the lens is. The fourth case, a dome from three places 120 degrees apart, was short for another
reason (most of a solid thing is then seen from one place only: see below). With both, `bench.mjs all` has every
case at its mark.

The owner's real sessions give the same maps as before to the pixel (they were not among the wrong ones), in
about a third longer: eight passes of 600 lights in 2.2 s on a desktop where it was 1.7 s.

**Lights seen from one place only.** Where films check each other, a light seen in one film alone was believed
only if its line of sight passed near the straight run between the placed lights either side of it on the wire.
Where a whole stretch of the wire is seen from one place (the side of a solid thing that only one film faces),
that straight run cuts through the thing, and none of the stretch was placed: it was "set between its neighbors",
which is that same straight run. Such a light is now also believed if it sits beside a wire-neighbor in its own
film's picture (a misreading lands anywhere, not beside its neighbors), and is put on its own line of sight, as far
off as the wire is there going by the placed lights either side. (Taking that distance from whatever is beside it in
the picture did better on a pretend dome and worse on the real passes, where near strands hang in front of far
ones.) A pretend dome from three places: 91% of its parts placed where it was 57%, 56% within 5% of its size where
it was 48%; from four places 93% where it was 79%. In the real sessions' first two passes about a quarter more
lights have a place of their own (227 where it was 181), and maps move a little more from one pass to the next
(1% of their size where it was 0.2%), those lights being rougher until a second pass sees them.

**Filmed from one place.** In one real session all three passes were filmed from within two degrees of each other.
There is then nothing to tell depth by, and the map moved by 11% of its size when the third pass was added. The
map's screen now says so, and to move round the lights between passes.

## The film is never kept

The film of a pass is held in the phone's memory while it is being taken, read there the moment the flashing
stops, and let go at once: the places of the lights are all that is left of it. No film is sent to the server,
and the server has nothing that would take one; nor is any picture. (For a few hours on 9 December 2026 the
result screen could send a whole film to be looked into, and until 10 December each kept pass sent one small
still picture with its numbers. Neither is made any more: the three films kept from then, the tool that read
them and the stills in the passes already kept were all removed on 10 December.)

So what goes wrong with a real film has to be worked out from what the phone sends of each kept pass
(`map-passes/`, read by `passes.mjs`), from the bench, and from those three.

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

First tried with a real phone and a real light on 9 December 2026; how well real films read is not yet known.
