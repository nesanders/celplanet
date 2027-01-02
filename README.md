# CEL PLANET

Skate any square mile on Earth. Spin the globe, drop a pin, and the real streets, buildings, bridges,
rivers and hills of that spot — straight from OpenStreetMap and open elevation data — become a
cel-shaded skate city full of rails, pipes, ramps and spring pads. Traffic and pedestrians flow
through it at the density the neighbourhood suggests: people dive out of your way, and cars screech
to a halt when you cut in front of them. A Walkman plays a tape of original breakbeat funk.

Play it at **https://nsanders.me/celplanet/**. Once you've picked a square, the address bar holds
its coordinates, so you can send the link to a friend and they'll drop into the same city.

There are no goals yet: just skate, trick, chain combos and explore.

Built on the engine from Tokyo Sky Riot (three.js + TypeScript + Vite): the same toon renderer and
ink-edge post pipeline, skater physics (grinds, wall rides, vert airs, trick system), procedural
character animation, tracker/sequencer and synthesized + CC0 sample bank.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/ (relative paths; deployable to GitHub Pages)
npm run typecheck
```

Setting up the site and its optional device sync, as its owner: [ADMIN.md](ADMIN.md).

Needs a WebGL2 browser and network access to the map services below.

## Playing

1. Click / tap to start (unlocks audio).
2. **Pick a square mile**: drag to spin the globe, scroll or pinch to zoom, click to drop a pin — or
   use the search box (results take over the side panel until you pick one or close them) or a preset (grouped **by type** — city centers,
   famous squares, landmarks, waterfronts, skate spots, parks and wild places — or **by region**; the toggle
   remembers your choice. Each is listed once, with its city under its name; one you star moves up to the favorites). Slide the OpenStreetMap detail map to put the yellow square
   exactly where you want it. Choose a skater and a time of day (*local time* uses the real
   solar time at that spot), then **SKATE IT!**
3. Building a city takes a few seconds (fetching map data and terrain, then generating).

| | Keys + mouse (default) | Gamepad | Touch |
|---|---|---|---|
| Skate | WASD / arrows | left stick | left-side stick |
| Jump (near a rail = grind) | Space | bottom button (A) | JUMP |
| Trick (in the air, rolling, or standing still) | Q or left click | X / LB | TRICK (turns SPRAY by a wall) |
| Fire a power-up (MAG) | E | Y | MAG (shows when you have one) |
| Put up a ladder | G (two-hand: N, arrows: B) | left stick click | LADDER (shows when you carry one) |
| Boost | Shift or right click | triggers | BOOST |
| Spray paint | F or middle click | B | the TRICK button, which reads SPRAY (lime) while a wall to paint is in reach or a piece is under way |
| Camera | mouse (click to lock); tilt right up to take in the skyline | right stick | drag on the right |
| Recentre camera | R | right stick click | (the camera swings back behind you on its own) |
| Next Walkman tune | T | RB | ⏭ on the Walkman |
| Peek at the map (hold) | Tab or M | Back / Select | hold the minimap to peek; tap or click it to open the full map |
| Pause / menu | Esc or P | Start | II |
| Blades off / on | X (B two-hand, F arrows) | d-pad down | ON FOOT / BLADES |
| What's this? | pause menu, then tap | pause menu, then point with the stick; or X on the street map | hold a finger still on the view (away from the buttons) |

**With a gamepad** everything works from the pad, menus and typing included; the buttons above are an Xbox
pad's, and the game names them as they're printed on a PlayStation or Nintendo one. On the select screen the left stick or d-pad goes
round the panels, the right stick and triggers turn and zoom the globe, X drops a pin in the middle of it, Y searches, LB
goes to the next panel and Menu skates. On the street map the stick moves a pointer: A puts a waypoint there, X looks the
place up, the triggers zoom, Y finds you and LB goes to the legend. *Stick camera* and *Rumble* are in Settings › Controls once a pad's been used.

Other keyboard layouts (two-hand, arrows) are under Settings in the pause menu (Controls › Layout, along with Invert camera Y).

**Things to try:** jump onto handrails, roof edges, bridge railings and the long train-track rails;
skate fast alongside a building to wall-ride it, then jump to kick off; hit vert quarter pipes for
big airs; ride the yellow spring pads onto rooftops and grind the wires strung between them; land
on a car roof to surf it; skate past pedestrians at speed. Falling in the water fishes you out at
the last dry spot, or, if you came down far from it (a long glide, a rocket jump), on the nearest
shore: open, level ground, never an islet you couldn't leave.

**Tricks on the ground.** TRICK works with the wheels down too. Rolling, each press goes round three
kinds, a different one of each every time: a leg up (one foot, spiral, shoot the duck, star kick),
backwards (scissor steps, a moonwalk, backwards on one foot) and a dance on the roll. A leg lift lasts
2.6 s, a dance 4.5 and backwards 5, or as long as you hold the button; steering is as usual, and
jumping, braking, boosting or grabbing a car ends it. They're worth a little, and like a grind they
keep a combo alive from one jump to the next (the same one again within 20 s pays nothing). Standing
still it's a dance that goes on till you skate off, for no points. (`src/game/groundtricks.ts`; the
poses are in `anim.ts`.)

**On foot.** The blades come off (X, d-pad down, or the ON FOOT button: about a second, and the same to
put them back). You're a third as fast, jump knee high, and there are no tricks, boost or power-ups; but
you can climb anything with a side to it by walking into it, as much as five storeys at a time, counted
from wherever you last stood. The boost bar shows what's left in your arms, and on a wall that goes up
further than they do there's a line across it, marked MAX, that turns red as you near it: push on past that
and your hands slip off. A roof that's just past the limit (3 m, `EDGE` in `onfoot.ts`) you still get onto. Each hand and foot keeps its hold while you go up past it (two-bone reaches to
places on the wall, `src/game/climber.ts`), and at the top they take the edge. Stick along the wall to go
sideways, away to come down, jump to let go. Fences and rails you go over. You can still paint, take
photos and talk to people. (`src/game/onfoot.ts`; the poses are in `anim.ts`.)

**Ways out.** Here and there a street that carries on past the edge of the square goes into a tunnel, a
colour to each side (blue north, yellow east, pink south, green west): up to three a side, on the WAY OUT
layer of the map and as arrows on the minimap's rim. Skate on down it for about 45 m and the next square mile is loaded
and you come out on the same street over there, with your cans, points, power-ups, ladders, crew and
score; turn round any time before and nothing's happened. The next map is fetched while you're still in
the tunnel, so if it can't be had you're told there, not after you've left. TURN BACK on the loading
screen puts you back where you were, and going back the way you came is the same square you left. Push at
the edge anywhere else and you're told where the nearest way out is. (`src/world/gateways.ts`: a tunnel
is a hole in `World.groundAt`'s edge wall, so the skater, the camera and everything else see one.)

**Tricks on a rail.** TRICK while grinding hops you into another way of standing on it (frontside,
soul, royale, makio, unity, fishbrain); pull back as you press for a low one (coffin slide, superman,
handstand), push to a side for a 360 back onto the rail. Each counts once a grind, a spin three times,
and each is worth more for the ones before it. (`src/game/grindtricks.ts`.)

**Feel.** A grind catches with a clank pitched by what it's on (wires ring high, ledges and coping
thud), a spray of sparks and a nudge of the camera. Landings after more than a second in the air
come down with weight: a ring of dust, a punch and shake of the lens, and from the biggest
(1.5 s+) a beat where the world nearly stops. Pull off a big landing, a long grind or a combo of
three or more near people and the ones strolling or standing about stop, turn and clap or throw
their arms up (a ripple of applause if there are a few; hands full, they just watch), and passing
skater crews wave you on.

**Sound** stays out of the way: the crowd claps but doesn't talk (no voices on dives or cheers),
horns and screeches are quieter, and every effect has a minimum gap before it can play again, so a
busy moment can't stack into a racket. The effects bus rolls off the harsh top end and a soft
compressor rounds off pile-ups. There's no controls pop-up on arrival; they're in the table above
and under CONTROLS in the pause menu.

**Street clutter** is fair game: cones, bins, A-frame signs, café chairs and tables, crates,
shopping carts, wheelie bins, balls, cans, bottles and newspapers get knocked flying, rolled down
hills, crushed flat or smashed (and score a little); bike racks, benches, planters and bus-shelter
roofs are grindable; hydrants, mailboxes, vending machines, phone boxes and market stalls react
when you slam into them.

**No streets?** Pick somewhere unmapped but hilly (mountains, moors, dunes) and the loader offers
to let you skate the bare terrain instead; the minimap shows contour lines. Light clutter knocked
into a river floats off downstream-ish; metal furniture sinks.

**Stopping:** pull the stick (or key) back against the way you're rolling to brake, right down to
a standstill; keep holding and after a moment you roll off the other way. Let go and you coast to a
stop, and once stopped you plant your feet, even on a slope. Stand still a few seconds and your
skater starts dancing to the Walkman's beat: ORBIT top-rocks and does the running man, MERIDIAN
waves and two-steps, PIXIE hops and cheers, DUNE nods along with his hands in his pockets or breaks
out the robot.

**Gatherings:** plazas, pedestrian streets and parks have groups doing something together, mixed
by region: b-boy cyphers (New York, Tokyo, Europe), capoeira rodas (Latin America), soapbox
speakers (London most of all), marches with placards, tai chi in East Asian parks, drum circles
(West Africa, Brazil) and bhangra-style dance parties (South Asia). Air or grind over one and the
crowd goes wild (and you score); skate into them and they scatter like anyone else, then drift
back.

**Everyday life** happens where it would, when the weather and the hour allow: picnics on the
grass, sunbathers on towels under parasols on the beach, kids chasing each other round suburban back
yards, pickup games of basketball or football on the courts (with a ball going round), café tables
on the pavement, a yoga class in the park in the morning, a queue at the bus stop at any hour, chess
in the park with old men looking on, market stalls with browsers (night markets in Asia), and
people fishing off the quay. No picnics in the frost and no sunbathers at night.

**Locals:** two dozen one-of-a-kind characters live somewhere on Earth, a few to each square and
never the same one twice in it: the Balloon Seller, the Living Statue (gold, frozen, until it isn't),
the Juggler, the Unicyclist, the Crossing Guard with the lollipop, the Pizza Chef, the Painter at
an easel, the Saxophonist, the Mime, the Dog Walker with five dogs, the Angler at the water's edge,
the Astronomer, the Mountaineer (out in the wilds — try Everest), the Bubble Maker, the Window
Cleaner halfway up a tower, the Ice Cream Seller, the Conductor, the Pigeon Whisperer (whose birds
scatter when you roll through), the Stilt Walker, the Astronaut, the Piper, the Roller Waiter, the
Surveyor and the Kite Flyer. Each turns up where they belong and more often in some parts of the
world than others. They set up clear of any group already gathered there (dancers, a cypher, a
picnic, a march's route). Roll up to one to say hello: they wave, you score, and they join the collection
of locals you've met (kept in your browser).

**Other skaters:** crews of skaters cruise the streets in a loose line, the leader picking the way
at each junction and the rest riding in its wake, with the odd hop off a kerb. How many depends on
the place: nobody on bare land or in a square with hardly a street, a lone pair in a quiet
neighbourhood, and three or four rival crews (Neon Nomads, Soda Riot, Night Bus, Mango Squad,
Concrete Kites, Paper Tigers, Bubblegum Bandits, Static Heads), each in its own colours and cut, in
a big city's centre. They're friendly: ride past and they wave, and you wave back. They show on the
street map in their crew's colour.

**Boom boxes:** people out with their music, each playing a tune off the same tape as your Walkman
but never the one you're on. It comes up as you go by, on the side they're on and through a small
speaker, while your own tape stands back; the first time, the title pops up. Five kinds: strutting
along with a silver box on the shoulder, holding a red one up in the air on the corner, lugging a big
two-tone by its handle, and, on skates, a bazooka tube on the shoulder or a sound system worn as a
backpack. The walkers step on the beat, and everyone moves to their own tune. Stop beside one and
they stop too, so you can hear it out. A big city has three about (two on phone settings), a
town one, the wilds none; ones you leave behind turn up again further on. They're on the minimap and
the street map as little pink boxes.

**Photo hunts:** here and there somebody with a camera is standing about (a camera floats over them;
PHOTO HUNT on the map, off to begin with; also on the minimap close by). Skate up and hit TRICK: they
hand you a photo of a real spot somewhere in the square, with no name and no marker. It stays pinned to
the screen (tap it, or PHOTO HUNT in the pause menu, for a proper look). HINT names the part of town.
Stand about where it was taken, facing the same way, and green corners close round the view: TRICK takes
your own, which says what it was, pays 6 points (4 with the hint) in game mode, and goes in the album. A
city has up to four of them, a town two, the wilds one if there's anything there to photograph. You can be after three at once in a square: they're
pinned up in a fan (a column, on a tall screen), the one you're lined up with comes to the front, NEXT PHOTO
on the card turns them over, and they wait for you in their own square if you leave.
Subjects are things that are really there (art, landmarks, named buildings, rides, waterfalls, streets)
with a clear line of sight, and a photo with nothing in it is thrown away (`src/game/photoquest.ts`).

**Your crew:** skate up to one of the crews and press TRICK. Do somebody a favour (put their mark up somewhere hard to reach, find
what they've lost, take their photo) and they ride with you, up to three at once; swap them under CREW in the pause menu. Each adds
10% to your combos. In GAME mode some walls want one, two or three skaters with you (the little heads under the pin) and pay more.
In FREE SKATE they'll come along for the asking and no wall needs them.

**Field guide:** 198 things to spot in twelve sections: animals, characters, crews, boom boxes, street
life, boats, trains, planes, rooms, art, big things and places. Get close with it in view and it's
stamped in. THIS MAP lists only what's really in the square you're in, from scratch the first time
you go and saved for when you come back (a square mostly over an old one carries on with it), and
finishing it is marked. EVERYWHERE is all of it, added up over every map, with the maps you've completed.
PHOTOS is the photo hunt album. It's in the pause menu and on the select screen (`src/game/guide.ts`,
`src/ui/guidebook.ts`; pictures are kept in this browser).

**Uncovering the map:** in game mode the street map starts as a sketch and fills in with its streets,
buildings and markers where you've skated, further from high up. Each of the sixteen blocks pays when
it's done, and so does the whole. What you've uncovered is saved by place. Free skate shows it all
(`src/game/uncover.ts`).

**Street map and GPS track:** the pause menu's STREET MAP has a legend of everything on it (each
marker drawn in the legend just as on the map, with counts: cans, walls left by kind, painted,
skaters), and a GPS TRACK panel. Your route is recorded by default every time you skate (pause it and
on there; each switch-on starts a new segment), drawn on the map as a pink dashed line, and
downloads as a GPX 1.1 track with real latitude, longitude, height and time. Point at a line of the
legend to see that kind of thing alone on the map, and click (or tap) it to show or hide it: your
choice is remembered, and the hold-Tab map uses it too. To begin with only the walls to paint, the
shops, your waypoint and your route are shown; ALL and FEWER switch the lot. The last eight routes
are kept in your browser and listed on the globe screen under YOUR ROUTES, each with a thumbnail,
distance and time: click one to go back to that square, ⬇ for its GPX, ✕ to forget it.

**The Home Team:** wherever the square has a stadium or an arena, its team is out training: half a
dozen players in a made-up club's colours running a drill of whatever the ground is for (from the
map's sport tag, or what the region plays when it doesn't say): passing circles for football,
throwing routes for American football, catch for baseball, fielding practice in whites for cricket,
bounce passes for basketball, sticks out for hockey, laps for athletics, with the coach in the
middle on the whistle.

**Through the windows:** every window looks into a room, painted in the same thick ink and neon as
the rest of the world. There are sixteen kinds of home (a bunk pod, a neon gamer den, a grow room, a
galley, a synth studio, a sunset lounge, a wall-sized aquarium, a robot workshop, a tea room, a
sneaker shrine, a rocket bedroom, a space-age sitting room, a dojo, a tiled spa, a library with
ladders, a graffiti studio) and eight kinds of office for most towers (an ops room, server racks, a
hologram boardroom, work pods, a bio lab, a mech bay, a canteen, a vault), each with its own floor,
ceiling, strip of light and things hanging overhead. They come in different depths and widths, their
colours lean different ways, there's someone walking about in some of them, and at night the lit
ones glow. Very rarely (about one window in fifteen hundred) a window shows a slice of life
instead, its curtains drawn back: a mad scientist between two coils, a couple arguing, the nosy
neighbour with binoculars, a living-room disco, a dog with the remote, a ghost, a flambé gone big,
dinner for two (one of them a hologram), a robot sitting for its portrait, another looking for its
own head, a teleporter mishap, a houseplant that bites, a cat riding the vacuum, somebody floating
about because the gravity's off, and three dozen more. There are fifty, each in a room of its own,
and each moves between two poses, like a drawn cartoon. They can turn up mirrored, so two windows
with the same scene still differ. Tilt the camera right up to look at the towers.

**On a phone or tablet** the game goes fullscreen when you tap SKATE IT (and again on RESUME if you
left it); switch that off under pause menu › Settings › Controls › Fullscreen. Added to the home
screen it opens fullscreen too (`public/manifest.webmanifest`). iPhones don't let web pages go
fullscreen, so there, add it to the home screen. The touch layout keeps the left side clear for the
stick: the buttons sit in one cluster under the right thumb (JUMP in the corner, TRICK/SPRAY beside
it, BOOST above, MAG and LADDER between them when you have one), the minimap is in the top-right
corner with the score beside it, and pause and the Walkman's cassette are a small, faint pair at the
top centre.

**BOOST** (pause menu › Settings › Gameplay) sets how long the boost tank lasts and how fast it refills: classic, or
2×, 3× (the default) or 5× longer and faster.

### Lines and gaps

Every square gets up to sixteen **skate lines**, built from whatever the map has: strings of flat
roofs heading roughly one way, in the spirit of Tony Hawk's gap-linked parks and the rooftop routes
of Jet Set Radio and Bomb Rush Cyberfunk. Each one starts in the street with a way up: a bank ramp
onto a low roof, a glowing green **lift rail** that carries you up the side of a tall one (it holds
its speed uphill), or a launch pad aimed onto the roof. From roof to roof, each hop gets what it
needs, measured against the skater's own jump: nothing but a painted lip and an edge to grind where
an ollie at cruising speed clears it; a launch pad aimed exactly at the next roof where it doesn't;
and over the wider streets a wire, or a lift rail up to a higher roof. A long pink rail takes you
back down to the street at speed (or down onto a lower roof), with a kicker where it lands.
Chevrons painted in the line's colour show the way, and the lines are drawn dashed on the minimap
and the pause map, with a dot where each starts.

Every hop is a **named gap**, named after the building you land on or the street you clear
(STEP UP, SKY DIVE, WIRE WALK, SKY LIFT, … when there's no name). Gaps score inside your combo, and
linking most of a line's gaps in one combo scores the whole line.

No rail goes through a building: every rail the kit, the lines, the bridges and the train tracks
place is checked against the buildings' walls (and against sitting inside one), and the buildings'
own grind edges are trimmed where they meet a taller neighbour.

### Up high

Four things that make the height of a city worth using (`src/world/heights.ts` puts them together,
last of all the pieces of a square, so nothing placed before them moves):

- **Paint pays more up there** (`highSpots` in `src/game/graffiti.ts`). About a third of a built-up
  square's paint spots are 12 m up or more, on roofs and on the walls that stand over them, first of
  all where there's a way up. They pay double, and triple from 35 m, in points and in style; their
  pins have a gold star for it. The highest roof with a way up takes the **CROWN PIECE** (×5): a gold
  crown turns over it with a light above. There are cans on the roofs too. The spots have dice of
  their own, so the older walls, and what's saved about them, stay put.
- **Lifts** (`src/world/hoists.ts`): up to 16 window-cleaning platforms on the fronts of tall
  buildings, and a hoist beside each tower crane. Green arrows run up the wall. Skate on, and it
  goes; jump off wherever you like (a jump from a rising one goes higher). It comes to the end you're
  waiting at, and runs up and down by itself when nobody's near. They need open pavement at the foot
  and open roof at the top, and keep off balconies, billboards, hanging signs and wires.
- **Updrafts** (`src/world/updrafts.ts`): up to 18 columns of warm air, over vents in streets,
  squares and car parks and over chimneys, drawn as orange ribbons swirling up. The glider climbs at
  8 m/s in one, to a little over the roofs around it, and circles by itself when you let go of the
  stick. The vent puffs you up high enough to open the glider. Flat towns and open country have
  them too.
- **The high route** (`src/world/highroute.ts`): chains of three to nine flat roofs, 28 m up and
  more, joined by long gold wires with lanterns and by skybridges you can roll over or grind. Wires
  carry you uphill as well. Each chain has a lift where one fits. It needs tall flat roofs close
  together, so low towns have none.

Lifts, updrafts, the route and the starred pins are on the minimap and the street map, with counts in
its legend. On phone settings there are fewer of each, and together they add about 4% to the draw
calls.

### Rooms inside

A square has rooms cut into its real buildings, with open doorways you skate straight through: the
denser it is the more there are, from 3 in a suburb and 11 in a town to 24 or so in Paris, 33 in
Shibuya and 44 round Times Square. They're the same rooms in the same places on a phone as on a
desktop. **INTERIORS** in the settings turns them off from the next square (`?interiors=0` or `1` overrides it):

- **An arcade**: a glass-vaulted walk through a block from one street to the next, shop fronts down
  both sides, benches to grind and planters to dodge down the middle.
- **A hall**: one big room with two or three ways in. A station gets a clock, departure boards and
  rows of benches; a market gets stalls with counters to grind; a museum or library gets a gallery;
  a factory's loading bay gets crates, ledges and ramps. High ones have a balcony with stairs and rails.
- **Eleven more kinds of room** (`src/world/halls.ts`), a third of all the rooms there are, from a dozen
  metres long to nearly fifty, each with its own floor, roof and light:
  - *A skate hall*: a big quarter pipe, a funbox with a rail and a hubba, a spine and ledges.
  - *A bowling alley*: every pin's real. Put a ball, yourself or anything else down a lane; all ten is
    a STRIKE, and they're set up again once you've moved off. The dividers grind.
  - *A game centre*: rows of flashing machines, a prize counter, claw machines.
  - *A sports hall*: a basketball court with a game on, a stand to ride up where there's room.
  - *Empty baths*: a tiled pool with the water let out, coping all round, deeper at one end.
  - *A food hall*: kitchens round the walls, long tables, lanterns.
  - *A picture house*: a stage with a ramp up to it, rows of seats to grind, and a film showing.
  - *A winter garden*: palms and flower beds under glass, a fountain, a class on mats.
  - *A data centre*: racks of lights, and cable trays that ramp up from the floor to grind along the top.
  - *A library*: bookcases, reading tables, a globe.
  - *A warehouse*: racks of boxes nearly to the roof, to ride the sides of and skate along the top of, a belt that
    carries you up there, forklifts, robots and a packing line. Where the map has warehouses, up to three have one.
  What the map calls a library, a cinema, a sports centre and so on gets the room to match.
- **A shopping mall**: one in a city, two in the densest or where the map has several. Two or three floors of shops round
  an open middle under a glass roof. Escalators run in pairs, up and down, to a bridge across the
  middle: they carry you, and the handrails on the way up take a grind to the top. The balustrades
  are rails too. The fountain goes off under you and throws you out through the glass; drop in
  from the roof and you go through it the other way. Broken panes are whole again after a while.
- **A parking garage**: one in most squares, up to four in the densest cities. Two ramps side
  by side climb through every floor to the roof, a ramp and a U-turn each. Handrails, parapets, kerbs
  and parked cars to grind, a painted number and a colour for each floor, and on a lower floor a gap in
  the parapet with a kicker out over the street. From the roof a wire goes on to a taller building,
  from roof to roof as far as the high route where it's in reach, and another down to a lower one.

- **A skyscraper's lobby**, with a lift to the roof. Only where there are towers, and never more than
  four in a square: the tallest one with room for it always has one, and the others are more likely
  the taller they are. From outside, look for a dark strip of glass up the front with a lit car in
  it. Follow the glowing line across the floor to the open doors marked ROOF, roll in, and it goes.
  The car is glass, and most run up just inside the front of the building, so you watch the city drop
  away. On the roof there are ledges, a ramp off the edge and often a helipad; roll back in
  to ride down.

And up to four that aren't on the map (one in a village, two in a town): **a hidden skate bowl**, quarter
pipes round three sides, and **a back-room club** with a dance floor, a bar and music of its own off the
soundtrack, heard muffled from outside. Look on the quiet side of plain buildings for a lamp over a
steel door and an arrow sprayed beside it, or for an open hatch on a roof. The first time in is worth
2,500 style and 5 points; from then on the room and its paint spots show on your map, and it stays found.
The map's legend says how many of a square's there are left to find.

The doorways have lit signs, and the street map marks them (WAY IN). See `src/world/interiors.ts`:

- *Which buildings.* Any big enough footprint will do; what the map says about it (a station, a
  market, a mall, a covered way mapped through it) only makes it likelier, so squares where nothing
  is labelled still get them. How many goes by the floors stacked over each square metre of ground
  (`roomsFor`), in two goes: a few of everything, then more round those by density. Adding to the
  second never moves what the first chose, nor a secret room someone has found. The ten newer kinds are
  added after everything else (`addMore`), half as many again as there were. Where the street's ground
  would come up through a floor, `World.sinks` stops it at the room's edge. The device never comes into it. They're spread out, and each one of a kind makes another of it less wanted. Nothing is cut where a doorway would open onto a wall, water, a steep
  bank or nowhere near a street. A square with no big buildings gets no rooms.
- *Garages* (`src/world/garage.ts`). Buildings the map calls parking come first; a city square without
  one makes a garage of a plain unnamed block. Not one with a tower, footbridge or railway over or
  through it. The street floor is a room like the others; the floors above cover the whole footprint
  and are open all round. They're stacked `deck` surfaces, and what stands on them (cars, ramps,
  parapets) says with `Surface.from` how high your feet must be for it to count, so it isn't there for
  the floors below. Past 110 m a flat backdrop stands in for the inside. The wires are `garageWays` in
  `highroute.ts`.
- *Malls* (`src/world/mall.ts`). Where the map has a mall or a department store it comes before
  anything else is chosen; otherwise a city gets one out of a big plain block. Upper floors are `deck`
  surfaces with a hole in the middle, escalators are ramps with a `belt` on them (`World.belts`), and
  `src/game/glassroof.ts` moves you along the belts and breaks and mends the glass.
- *Lobbies* (`src/world/lobby.ts`). Chosen last, so no other room moves for them: flat-roofed towers
  of 60 m and up, at least 40% as high as the tallest that can take one, drawn by lot with the
  odds going up as the sixth power of the height. The lift goes behind a flat stretch of facade with
  an open view, else up the inside. `Lifts` runs the cars: the floor and the doors are moving surfaces
  (`World.dynamic`), the car comes to whichever end you're at, it won't leave with you in the
  doorway, and body and camera are both kept inside it while the doors are shut. `showLift` draws the
  shaft only when you're in it or could see into it.
- *Secret rooms* (`src/world/secret.ts`, `src/game/secrets.ts`). Small unnamed blocks, by preference
  low, a few streets from the middle, with a door well away from any road for cars. What you've found is
  kept by latitude and longitude (`cel.secrets` in localStorage). The club is one more source for
  the boom boxes' tape deck (`Boomboxes`).
- *How it's cut.* The footprint stays as it was. The solid building gets a hole the shape of the room,
  a slab goes over it from the ceiling to the roof, and the facade is drawn with the doorways cut
  out. Whatever later stands on the roof stops at the roof.
- *The camera* stays under ceilings and lintels, and treats a balcony as a floor from above and a
  ceiling from below.
- *Light.* What's inside has its light painted in, so it glows onto the street at night; whoever's
  inside is lit to match.
- *Paint.* A spot on a wall where a doorway goes moves along to the wall beside it, and keeps its
  saved tag.
- *Paint and cans.* Each room has blank boards on its walls: one big enough for a piece, which pays
  double, and up to three for a tag, plus a can or two. They can only be painted from inside. They're
  numbered after the square's other walls, so saved tags stay where they were.
- *Sound.* Wheels, grinds, voices and boom boxes echo (`setRoom` in audio/engine.ts); the music on your
  headphones doesn't.
- *People.* Rooms are busy: about one person to every 8 or 9 square metres (60% of the places on phone
  settings). Queues and clerks at a station's desk, people under the departure boards and on the
  benches, shoppers at windows and stalls, a guide and a party in a gallery, crews and a b-boy
  cypher in a warehouse, people leaning on the balcony rail, and streams walking door to door round
  the furniture. They dive, duck behind the counter and cheer tricks. Each room publishes its seats,
  counters and walking rounds (`Folk` in interiors.ts); `src/sim/indoors.ts` fills them.
  They keep out of the furniture: a map of the space round everything in the room (`Nav`) plans
  the rounds, the way back to their place after a dive, and where a dive can land.
- *Cost.* A few draw calls and about 3,500 triangles a room (6,000 to 9,000 for a mall), drawn only within 75 m and,
  from the street, only when a doorway faces you. Choosing and filling eight takes about 0.1 s. Its people are
  instances in the street crowd's meshes, with the simpler bodies used from 15 m indoors.

### Power-up trade-ins

Two modes, picked on the select screen under TIME (or Settings > MODE, from the next square;
`?mode=free` or `?mode=game` in the URL): **GAME**, below, and **FREE SKATE**, where every power-up is
yours from the start, there are no shops, and the POWER-UPS page just switches them on and off.
`?trade=0` in the URL gives the older game, with MAG and ladders lying about. In GAME, instead of finding power-ups lying about, you earn them by
tagging this square: a tag is 1 point, a piece (wall or rooftop) 3, and twice, three or five times that up high. Points are spent at the
square's **shops**, in any order you can afford, and what you trade for is yours in that square
from then on. All of it lives in `src/game/powers.ts` (costs, charges and refill times are constants at
the top) and `src/game/stores.ts`; the skater, MAG and ladder code only expose small hooks, so
`?trade=0` gives back the old game exactly (scattered MAG and ladder pickups, the
glider always there).

| Cost | Power-up | What it does |
| --- | --- | --- |
| 3 | GLIDER | the hang glider (jump again in the air); without it, there's no glider |
| 4 | PAINT RADAR | arrows on the minimap's rim point to the nearest open walls and cans beyond its edge |
| 6 | LADDERS ×2 | two ladders in the pack; one left standing comes back to the pack after its five minutes |
| 8 | HITCH | skate up behind a moving car and press trick to grab its bumper; trick again (or jump) lets go, keeping its speed |
| 10 | AIR DASH | boost in the air for one burst of speed toward the stick; it comes back when you land |
| 16 | SUPER JUMP | jumps, rail jumps and wall jumps twice as high; 3 charges, empty to full in 30 s, then plain jumps while empty |
| 28 | MAG SKATES | MAG traction in 5 s bursts (the power-up key), recharging over 30 s after each |
| 40 | ROCKET JUMP | from the ground, 20× as high as a jump (about 40 m; never off a wall); recharges over 30 s. **C** (Y on two-hand, D on arrows, d-pad up on a gamepad, ROCKET on touch) |

Everything together costs 115 points. A dense downtown square (Times Square, Paris, Shibuya) has
700 to 900 points of walls (about 310 of them at street level), a small city (Burlington, VT) about
260, and a quiet suburb with nothing tall about 76.

**Shops.** Each kind of shop sells its own line, set up in front of a real mapped shop of that
type: SKATE & SPORT (sports, bicycle, shoe and outdoor shops) sells GLIDER, AIR DASH and SUPER
JUMP; HARDWARE (hardware, DIY, garden centres) LADDERS; ELECTRONICS (electronics and phone shops)
PAINT RADAR and MAG SKATES; ART SUPPLY (art, craft, stationery) PAINT RADAR; GARAGE (car repair,
tyres, fuel) HITCH; and a ROOFTOP STALL on a flat roof sells ROCKET JUMP. Up to four of each kind,
spread out; then MOD WAGONS (a box van with its serving hatch propped open over a counter of stock, a
string of bulbs and a menu board on the pavement) park at the kerb selling whatever is still short, until every power-up
can be bought in at least three places on the square (sparse places get mostly vans). Each shop
has a glowing door, its sign, a ring to stop in and a light beam you can see from a distance; they
show on the minimap and the street map as lettered tiles. Roll to a stop in the ring and the
counter opens: up/down to pick, ENTER / SPACE (A) to buy, ESC (B) or the ✕ to leave.
The vans are solid, and power-ups don't fire while a counter is up.

The pause menu's **POWER-UPS** page is for switching what you own on and off and for reading up:
each power-up you don't own says what it costs and which shops sell it, and selecting it sets a
waypoint to the nearest one. In game mode the points you have to spend sit beside the STYLE
score. Slim bars over the boost bar show what SUPER JUMP (a third per jump), MAG and ROCKET
have left, for whichever you have on: bright when there's enough to use, dim while they refill.

### MAG traction

Three horseshoe magnets are hidden in every square mile (`src/game/magnet.ts`): one on a roof only
a spring pad throws you high enough to reach, one out along a high wire you have to grind to, and
one tucked into a courtyard or the back of a park, as far from any street as the square allows. A
faint shimmer rises over each when you're within 70 m, and it crackles when you're close. Take one
and it waits in your pocket (one at a time; it comes back two minutes later); fire it with
**E** (Y on a gamepad, MAG on touch) when you want it.

For 30 seconds the wheels grip like magnets: you hop and spin as they light up cyan over a glowing
hover disc with arcs of current up your legs. Steep roofs, pyramids and hillsides skate like flat
ground (you can stop and stand on a slope), and skate into any wall and you're on it: forward goes
up, sideways goes along and round corners onto the next face, boost goes faster, and with nothing
on the stick you hold still. The camera drops below you, looking up the facade. Top out and you pop
over the edge onto the roof (WALL CLIMB); jump to kick off (MAG KICK); come back down to the street
and you roll away. The glow stutters for the last four seconds, and when it runs out on a wall you
let go.

### Pause menu

RESUME, STREET MAP, FIELD GUIDE, PHOTO HUNT (when you're on one), WHAT'S THIS? and POWER-UPS (when trade-ins are on) at the top; then **YOU**
(TAG MAKER, FLAIR) and **THIS SQUARE** (BACK TO START, FAVORITE, RENAME FAVORITE for one you've starred, COPY LINK, NEW SQUARE MILE); then
SETTINGS, in four sections: GAMEPLAY (boost, mode, map detail, interiors, tips, control hints, landmark names), CONTROLS
(key layout, camera distance, invert Y, fullscreen), GRAPHICS (quality, rain, view and detail distance, memory saver,
window interiors, performance mode, time of day) and AUDIO (sound, music, effects, voices, and TRACK, which steps
through the tape either way). A row is a name and a value. What it does is a line of a few words (`note` in
`buildMenu`), shown only while the row's highlighted; `next: true` adds that it takes effect on the next square.
The same settings open from the select screen, graphics first: ⚙ beside the search box, or ⚙ SETTINGS
on the card of the place you've picked.
The footer shows style, best combo, walls and points earned. BACK from a page lands on the row that
opened it.

### One voice

Everything the game has to say goes through one slot (`src/ui/voice.ts`): street names, sights, points,
pickups, warnings. One message shows at a time, the more important ones go first, and stale ones are
dropped, so on a phone nothing is written over anything else.

### What people say

The townsfolk talk, in a language nobody's ever heard. Six voices (`src/audio/babble.ts`): a quick,
high, excitable **boffin** given to tripping over a word and swooping up and down the scale, a low
**mumble**, a friendly **chatty** one, a bright little **sprout** (every child, and a few grown-ups), an old
rasping **gravel**, and **wired**, dead level and in tune, for some of the ones with augments. Each is a
bag of 26 to 34 single syllables cut from CC0 recordings of people talking nonsense
(`tools/build_voices.py`: split at the dips in loudness, evened out in pitch and level, then given a
bigger or smaller head with a formant shift; 310 KB for all six, fetched after the game has started). A
line strings a few together with a tune over the top that says what sort of line it is: a hello, a
story, a question going up at the end, a grumble going down, a giggle. Everybody keeps the same
voice, pitch, pace and accent, and has a pet phrase of their own.

Who talks when is `src/sim/chatter.ts`: pairs at tables, in queues and over chessboards take turns;
a speaker on a soapbox goes on at length; one marcher calls and the others answer; stallholders and clerks
try to sell you something; the trade-in counter says hello, thanks you or grumbles; whoever has a
photo for you calls you over; crews say hey as they wave; the ones you nearly run over yelp,
and may have a word to say about it once they're up. You hear one conversation at a time, from about 11 m, only
in the room (or street) you're in, with gaps that get longer the more you've heard. Heads nod along to the syllables.
Settings › Audio › VOICES turns it off.

### Name tags, landmark cards and the peek map

Rest the camera on something with a name for half a second (a named building, a station, a museum
or artwork, a shop or café up close) and a small tag appears over it with what it is and how tall
(`src/game/sights.ts`). Skate within a few dozen metres of a big named landmark and a card slides in
under the street name. Both are kept moderate so a dense old town doesn't chatter: one tag at a time
and six quiet seconds after each, cards at least 25 s apart and only for landmarks of some size,
nothing named again within a couple of minutes, and no tags while the camera's swinging round.
Settings › Gameplay › LANDMARK NAMES turns them off.

Hold **Tab** or **M** (Back/Select on a gamepad; press and hold the minimap on touch or with the
mouse) and the whole square's street map comes up over the live game, with the walls left to paint,
cans, skaters, ladders and how far you've skated; let go and it's gone. Nothing pauses.

**Waypoints:** tap anywhere on the street map (from the pause menu, or a quick tap or click on the
minimap) to drop a flag there. While you skate, an arrow round the minimap's rim points to it with
the distance, and the flag itself shows on the minimap once it's close. Tap the flag (or ⚑✕) to
remove it; skate up to it and it's done.

### Ladders

Ladders lie about on the pavements beside buildings (`src/game/ladder.ts`), as many as the place is
built up: none out in the fields or in a village, one in a suburb, three or so in a mid-rise
district and ten in a dense downtown (about 2.5 per unit of the square's floor-area ratio), more of
them by the denser blocks. A faint gold shimmer marks each from 90 m. Skate over one to pick it up
and it rides on your back for as long as you like (one at a time). Face a wall two or three storeys
high (2.4–11.5 m, with a roof to step onto) from up close and press **G** (N on the two-hand
layout, B on arrows, left stick click on a gamepad, LADDER on touch) to lean it there. Skate into
it and you climb, no MAG needed: push on the stick to go up (boost goes faster), pull away to go
down, jump to let go; at the top you pop over the edge onto the roof (LADDER). A ladder you leave
standing stays five minutes, flickers for its last few seconds, then goes and turns up as a pickup
somewhere else in the square.

### Graffiti

Every square mile has about 70 spots on its real walls and flat roofs (twice that downtown), the
same for everyone, marked with pins and chalk outlines (and on the minimap and the pause-menu
street map):

- **Pink pins: tags.** One can. Press spray as you roll past and your tag goes up in half a
  second, mid-combo. They're the most common: besides the blank walls by the street,
  house fronts, short stretches of wall and the far end of a long wall take one, about every
  20 m downtown. (They're picked after the original spots, from dice of their own, so the walls
  you painted before they came along are still the same walls.)
- **Yellow pins: pieces**, and **cyan pins: rooftop pieces.** Three cans. You stop and spray to the
  beat of whatever's playing on the Walkman (a metronome counts it in when the music's off).
  Every one's a different routine: shake the can (tap fast), sketch it (push the way the arrows
  point), fill it (hold, let go at the end), outline it (tap the rhythm) and sign it with one big
  spray. More stages, and harder, the higher up you are. All of it fresh is a *burner*; miss nearly
  everything and it gets buffed. JUMP leaves it and you keep the paint.
- **Cans** sit on handrails, rooftop wires, roofs and street corners, and also hang in the air
  over kickers and quarter pipes (launch to grab them), stand in parks and school yards, on steps,
  along footpaths and by the water; you carry up to ten, and they come back a while after you take
  them.

As you get near a tag or piece spot, a tip at the top of the screen says what it is, which way and
how far, and how to spray it (stop by the pin, get on the roof). Cans get no tip. **TIPS** in the
pause menu › Settings sets them to ON, LESS (each kind of tip a few times, then quiet) or OFF.

What you've tagged is saved in your browser per square mile, by where each spot is (older saves,
by number, are read against the spots as they were); the globe screen lists your walls. Every tag
is also kept by latitude and longitude, so a square mile picked a few streets away still shows the
paint you left where the two overlap: its own spot on the same wall counts as done, and anything
else stays up where you sprayed it.

So are your points, power-ups, ladders, cans and style (`src/game/progress.ts`): written as you earn
them, every few seconds, and when the page or installed app is hidden or closed. A save covers any
square centred within half a mile of where it was made, since two picks of one place are seldom quite
the same point. The same save has the uncovered map, your crew and any favour you're in the middle of, the
flag you put down, and where you left off (the last solid ground, and whether your blades were off), which
is where you start next time; BACK TO START in the pause menu is the square's own start. What's new each time: spray
cans lying about, cars, people and the weather, whatever you knocked over, and a combo you hadn't banked. Free skate earns points too, and leaves what you've traded for in GAME as it was. A
square with walls of yours but no save of its own starts with the points those walls were worth. A
browser and an app installed from it can keep separate storage (iPhones and iPads do), and private
browsing keeps none: the game says so if it can't save.

On a keyboard, **CONTROL HINTS** (pause menu › Settings, on by default, not offered on touch screens)
lists the keys for your layout down the left edge: skating, jumping, boost, tricks, spray, the
camera, the map, the next tune and pause, plus the MAG power and the ladder while you have them,
the row lighting up when it's the key to press now.
Tag every spot for *ALL CITY*.

A piece is watched from one place from beginning to end, picked as it starts: the whole wall in sight,
nothing in the way, on the side you came from if it can be. The camera cuts there if gliding would take it
through a building. Rooftop pieces go where there's no hut, tank or vent standing on them.

### Flair

Every piece you spray (a wall piece or a rooftop piece, three cans) earns an item of costume
flair, and the square keeps it: come back to the same square mile and it's still yours. There are
31 items in six slots, and each square hands them out in its own order (a shuffle seeded by the
square, the same for everyone), so different squares dress you differently:

- **Head**: gold crown, halo, party hat, bucket hat, propeller cap, cat ears, traffic cone, beret
- **Face**: round shades, star shades, heart shades, a writer's respirator, bandana mask
- **Neck**: spray-can chain, flower lei, bow tie, gold medal, spiked collar
- **Back**: hero cape, angel wings, bat wings, can backpack, jetpack, a deck on the back
- **Arms**: sweatbands, spiked cuffs, glow bangles, foam finger
- **Feet**: flame decals, ankle wings, leg warmers

A new item goes on as soon as it's earned. Pause › **FLAIR** turns the camera round to face you
and lists the six slots: ◀ ▶ steps through what you've earned for each (or none), so any mix
goes; *Take it all off* strips back to the crew's own look. Capes, wings and the jetpack take the
place of whatever the crew's uniform carries on its back (the boombox, the crate, the kites).
Pieces sprayed before flair existed are paid out the first time you come back. Items are built
from a few primitives each and merged into the skater's joints like the rest of the model
(`src/game/flair.ts`), so wearing them adds no draw calls; capes and wings swing on the same
springs as hair and scarves.

**Tag maker** (pause menu or globe screen): start from twelve ready-made tags or build your own:
the word, ten graffiti letterings, four styles (throw-up, 3D block, wild style, hand style), fill,
fade, outline, shine and 3D colours, depth, lean and tilt, drips, sparkles, spray haze, a swoosh and
an icon. Every wall you've hit shows your current tag.

## How a square mile is made

- **Map data** (`src/geo/overpass.ts`, `mapdata.ts`): one Overpass query for the 1609 m square
  (buildings with heights/levels, roads with lanes/one-way/bridge/layer, railways, water, land
  use, barriers, trees, lamps, shops, stations…), cached in the browser's Cache API. The data is
  projected to local metres (x east, z south) and clipped to the square.
  **Preset starts** (`src/game/startview.ts`, `at`/`dir`/`d`/`h` in `src/ui/places.ts`): a preset
  with a landmark starts you stood back from it on the named side with a clear line of sight (the
  sight line may stop at the landmark's own walls), turned a few degrees so you're beside it rather
  than in front of it, and the camera tilted up to fit it in and held there a few seconds. The TV
  tower at Alexanderplatz, Burj Khalifa, the Gateway Arch, Big Ben across the Thames, the Hall of
  Supreme Harmony and so on. Presets without one face the tallest tower in sight. An outline whose
  pieces are all raised (an arch mapped in segments) now gives way to them instead of standing as a
  solid wall.
  The menu's presets ship with their maps: `tools/fetch_presets.ts` downloads each one from an
  Overpass mirror (one request at a time, with pauses), keeps only the tags the game reads, and
  writes `public/presets/<slug>.json.gz` (about 0.2–0.5 MB each). Picking a preset loads that file
  instead of waiting on a map server; re-run the tool (`npx tsx tools/fetch_presets.ts <slug>…`)
  to refresh them, or with `--traced` to only look again for buildings OpenStreetMap lacks. The *Refresh preset maps* workflow (`.github/workflows/presets.yml`) does that
  for every preset on the 9th of each month. What it fetches isn't committed, or git would keep every month's copy of every map:
  it goes up as a release with one file on it, the newest three of which are kept, and the site's build lays the newest
  over the maps in the repository (`tools/preset_maps.mjs`; one committed since then is newer, and stays). For a few only,
  run the workflow by hand with their slugs;
  a preset that no server will serve keeps its old map and opens a "Preset map refresh failed"
  issue, which the next clean run closes. Mount Everest is flagged as bare land and goes straight to the bare hills.
  Presets ship their topography too: `tools/bake_elevation.ts` samples the elevation tiles through
  the game's own code (`sampleTerrain` in `src/geo/elevation.ts`) and writes the height grid as
  `public/presets/<slug>.elev.gz` (decimetre steps, gzipped: 30–110 KB each, 2 MB for all 40,
  against 15–20 MB of raw tiles), identical to a live load to within 5 cm. A preset then needs no
  network at all; the monthly workflow bakes any preset that has no grid yet.
- **Missing buildings** (`src/geo/footprints.ts`). OpenStreetMap is drawn by hand, and in many places
  the streets are there but not everything along them: a few houses in Manhattan, 200 in Burlington,
  ten thousand in Old Delhi. Every square gets the ones it lacks from Overture Maps' footprints, traced
  from aerial photos, up to 12,000 of them (the biggest first; the same ones on phones and computers).
  They're looked up while the map itself downloads, kept with the square, and add at most six seconds
  to a load when the server doesn't answer. The presets have theirs built in.
  Mapped buildings always win (`tidyTraced` in `mapdata.ts`, `src/geo/trim.ts`): a traced one that is the
  same building as a mapped one goes; one that only touches a street, a track or a neighbour is cut back
  along that edge, into two if a street runs through it, and goes if too little is left. None stand in
  water, out at sea, on sand, on a pitch, in a graveyard, on an archaeological site or on an airfield: from
  the air, boats, parasols, tombs, ruins and the paint on a runway look like roofs. Where they're packed wall to wall they become town houses of
  two to four floors with shops below, elsewhere homes; a measured height is used when there is one.
- **Statues** (`src/world/statues.ts`). What a statue is of, from its name and subject in the map,
  picks a figure: a robed torch-bearer, open arms, a seated Buddha, a veiled saint, a sword-bearer, a
  rider, an angel, someone seated, a bust, a sphinx, a lion, bull, horse, elephant, bear or dog, or a
  person in one of five poses. Its mapped height, colour, material and direction do the rest. One
  mapped as starting up in the air stands on whatever is under it, or on a pedestal built to reach;
  a statue mapped as a building or a stack of building parts becomes the figure, unless another
  stands on top of it (the Statue of Liberty's fort and pedestal).
- **Offline, as an installed app.** Installed to a home screen or desktop (or `?offline=1` in a
  tab), the game asks its service worker (`public/sw.js`) to save everything it needs: code, fonts,
  globe, music samples and every preset's map and topography, about 28 MB, listed with content
  hashes in `precache.json` at build time (`vite.config.ts`). Later launches fetch only what
  changed; the page itself loads network-first so updates arrive whenever it's online. The globe
  menu shows the progress, then "plays offline". Elevation tiles of other squares you play are kept
  too (the last 160), beside their maps (the last dozen), so recent squares replay offline. Search
  and place names need the network. Without an install nothing is cached and the worker passes
  every request through.
  The square can also be built from the **quick map** (`src/geo/overture.ts`): see *Waiting for the map,
  or skipping it* below. If neither answers, OpenFreeMap's vector tiles are the last resort
  (`src/geo/vectortiles.ts`): the same streets and buildings, with no trees, lamps or crossings.
- **Terrain** (`src/geo/elevation.ts`): Terrarium-encoded elevation tiles (AWS Open Data) sampled
  onto a 4 m grid, smoothed; rivers and lakes are carved in and filled with animated water. Where
  the tiles carry a dense city's towers rather than the ground (`src/geo/bareearth.ts`: radar
  heights over Hong Kong come back as smooth 10-20 m swells every block, on flat reclaimed land),
  the map gives it away: on that ground the main roads would climb 8-15% half the time, against
  1-5% elsewhere (hilly San Francisco and Cape Town included). There the terrain is smoothed until
  they'd be roads again, keeping hillsides a few hundred metres across. Tokyo, Paris and Osaka are subtler:
  their tiles carry rooftops a few metres high, so streets bend up and down block by block (Shibuya's
  bend half a metre in 10 m, against a quarter in hilly San Francisco and centimetres in New York).
  Where they do, the rooftops are taken out by a morphological opening (the lowest point within
  60 m, then the highest of those, which keeps landforms wider than that) and the result is
  smoothed; the bend decides how much of it to use, so San Francisco's and Lisbon's hills stay. Steep main roads alone
  aren't enough (mountain roads climb too): the square must also have twenty-odd buildings over
  30 m or be a fifth covered in buildings, so Mount Rushmore keeps its mountain. In those city
  squares, lone spikes go even where the tiles are otherwise bare earth (lower Manhattan's carry a
  few structures 25-50 m out of flat streets, a grassy hill with the motorway running over it):
  anything narrower than about 120 m, more than 8 m above the ground around it and falling away
  steeply on most of its edge. A hilltop's sides slope and a ledge on a hillside (Telegraph Hill's
  quarried face) drops on one side only, so those stay. A sculpture
  mapped on a cliff is carved into it as a colossal granite head looking down the slope.
- **Landmarks** (`markLandmarks` in `src/geo/mapdata.ts`): churches, monuments, museums, palaces,
  town halls, ruins and the like (from the building's own tags, or a landmark point inside it, since
  vector tiles carry no building types) are dressed for show, with no shop fronts or tag spots, in
  one of five styles (`src/render/streetart.ts`): **classical** stone (a giant order of columns,
  arches, cornices and balustrades, in travertine and marble tints); **Gothic** for churches and
  cathedrals (buttresses, stained-glass lancets with tracery, quatrefoils, grey and honey
  limestone); **Islamic** for mosques (a frieze of star tiles, pointed horseshoe arches framed in
  blue tile, lattice screens); **East Asian** for Buddhist, Shinto and Taoist temples, pagodas and
  shrines (vermilion columns, lattice doors, painted brackets under the eaves, a stone plinth); and
  **castle** for castles, forts, city gates and walls (rough-faced blocks, arrow slits); and
  **Indic** for Hindu and Jain temples (sandstone courses, niches each holding a figure, a pillared
  porch, and a curved, ribbed shikhara with its amalaka and golden pot over the sanctum; a gurdwara
  takes the Islamic look). `building:architecture` is read first (gothic, baroque, mughal,
  dravidian…; art deco and brutalist pick those designs for ordinary buildings). Where the
  map doesn't say, the region decides: East Asian in China, Japan and Korea (gates and walls
  included), Islamic in the Middle East and North Africa, classical elsewhere. A landmark over 60 m with no style
  of its own on the map (the Burj Khalifa, say) stays a glass tower. The
  mark spreads through the stacked parts of the same structure, so a monument mapped as a hundred
  pieces is dressed as one.
- **Build diagram** (`src/ui/buildviz.ts`): while a square loads, an exploded isometric stack of its
  layers (terrain, water and green, streets, buildings, trees, skate spots) fills in sheet by sheet
  as each build stage runs, drawn from the real map and elevation data, then the sheets fall together
  into one before the game starts. It's drawn a few items a frame inside a small time budget, so it
  barely slows the build; skipped in `?bot` test runs.
- **Solid where it looks solid**: boat rails (and the people aboard), rooftop gear, balconies, awnings,
  posts, billboards and stalls stop the skater. Thin wires, antennas, bushes and high signs don't.
  Fences and walls follow the slope of the ground they stand on.
- **Collision details**: bridge and walkway railings leave gaps where a path or stair meets them,
  and never bridge across a deck to the railing on the other side. Raised decks (filling-station
  canopies, footbridges, overpasses) are solid from below: you bump your head on the underside and
  can't step through their edges. Mapped fences, walls, hedges, crash barriers and jersey barriers
  are all solid (kerbs and gates aren't drawn as walls); bus shelters have solid back and side
  panels; and fast skaters can't tunnel through grind rails between physics steps.
- **Street-level walls** (`src/render/streetart.ts`, `src/render/wallart.ts`): shop fronts come from
  a texture of two strips of twelve 6 m bays, seeded by the square, so each city's posters and tags
  differ and every building starts at a random bay of either strip. Between the shops are roll-down
  shutters, vending machines, painted-out walls with a piece (sometimes with a character beside it),
  pasted-up poster walls over the torn remains of older ones, wheat-paste grids of one campaign
  poster, and brick walls that everybody has tagged. Posters come in twelve layouts (sunbursts,
  stacked type, halftone suns, band lineups, record sleeves, stripes, photocopied flyers with tear-off
  numbers, big dates, icons, duotones, targets, lost cats and dogs) over about fifty headlines and
  twenty colourways. The paint on them is by the town's writers (below), with a few stray stencils, stickers and spray
  marks about it. All of it is in the one shop-front texture: no extra draw calls.
- **The town's writers** (`src/render/writers.ts`, `src/render/letters.ts`, `src/world/streetpaint.ts`, `src/sim/painters.ts`):
  every square has eight writers in three crews (the ones who skate there), and it's their paint you see away from the shop
  fronts. A writer is a made-up name in the sounds of the local language, a number, three colours, a character put together
  from parts, and a *hand*: letters aren't a font but strokes on a grid, and each hand bends them its own way (how wide, how
  far they lean and lap, round or cornered, which ends flick). The same strokes thin are a marker tag; fat, bubble letters;
  with blocks and a cloud behind, a piece; squared off, roller letters. Each town has its leanings (`sceneAt`): tall
  black letters up the buildings of Brazil, chrome in Germany, paper and stencils in France, stickers in Japan, sign
  painters' brushwork in Mexico and India. All they ever paint is on one sheet drawn at the start; `streetpaint.ts` puts it
  where it'd go: side walls and yards (over a coat of old paint where there'd be windows), gable-end murals, rollers over
  the roof next door, the legs and edges of flyovers, hoardings, containers, quays, stickers on lamp posts, trains and
  vans, and the street's boxes and bins (`ThingPaint`: it stays on them when they're knocked flying). The same eight paint
  the shutters and walls between the shops, and the skate ramps. A few pieces glow after dark. Names go through a filter (`NEVER`, `TAKEN`, `BAD_NUMBERS`) for rude words, known
  writers and numbers that mean something ugly: add to it, don't thin it. Now and then there's somebody at a wall painting;
  get close and they skate off, dropping a can you can keep. Paint a spot and one of them may answer beside it, never on
  it: `bare()` keeps everything clear of the player's spots, painted or not. `?paint=0` for a town without.
- **Local language** (`src/geo/locale.ts`): shop signs, gig posters and some graffiti use the local
  language and script (Japanese, Chinese, Korean, Thai, Arabic, Persian, Hebrew, Cyrillic, Greek,
  Hindi and most European languages), mixed with the international words every city has. Most
  tags stay in Latin letters, as they do in most places.
- **Pedestrians** (`src/sim/crowd.ts`): jointed limbs (knees, elbows, ankles) on a walk cycle with
  planted feet, knee lift, hip sway and shoulder counter-twist; everyone walks at their own pace and
  style, and standing still they check phones, look around, fold their arms or pocket their hands.
- **Who's out, and what they wear** (`src/sim/outfits.ts`): a rough temperature from the latitude,
  the date, the hour and how dry the place is dresses the street: short sleeves, shorts, skirts and
  sun hats in the heat; coats, scarves, beanies, hoods and gloves in the cold, with everyone feeling
  it a little differently. The cold hunches people up with their hands in their pockets or rubbing
  them together; the heat slows them down and has them fanning their faces. The hour decides who's
  about, and how many: joggers at either end of the day, commuters with a coffee or a briefcase in the
  morning, kids, tourists lining up photos, shoppers with bags, parents pushing prams, couriers with
  parcels and older people with canes through the day, dog walkers, people glued to their phones, and
  at night people heading out, a few of them unsteady late on. `?temp=` and `?hour=` override it.
- **Land cover** (`src/world/landcover.ts`, `src/geo/climate.ts`): where the map has nothing to say,
  the ground is chosen from height above sea level, slope and a rough climate (deserts, steppes,
  tropics, polar cold, and the summer-dry Mediterranean belts of Greece, Iberia, the Levant,
  California, central Chile and the Western Cape): snow above a snowline that falls toward the poles, rock on cliffs, scree and
  alpine meadow above the treeline, then sand, dry grass or green below. Trees stop at the treeline.
  OSM glaciers, bare rock, scree, scrub and wetland are painted too. Downtown, where mid-rise and big buildings
  cover three tenths or more of the ground round about, the space between them and the kerb is
  paved rather than lawn (Wabash Avenue, Nathan Road), and so is ground where buildings of any
  kind cover half of it (a medina, a hutong); rows of houses keep their gardens, and the
  lawns and parks the map draws are painted on top as before. Mapped grass and scrub dry out with
  the climate, parks partly (Athens' hills go olive and gold, not lawn green).
- **City** (`src/world/`): buildings are extruded with procedural facades and lit windows at
  night. Each family has four designs (`src/render/facades.ts`), picked per building: glass towers
  are curtain wall, ribbon windows between concrete spandrels, bronze fins or a diagrid; flats are
  modern, a brick walk-up with sash windows and a fire escape (North America, Britain, the Nordics and Oceania), a concrete tower block with loggias,
  laundry, window cages and air-con boxes, Haussmann (French windows, iron balconettes, the long
  second-floor balcony), Mediterranean stucco with shutters and pots, or art deco (piers, chevron
  spandrels), or a Dutch canal house (dark brick, white window frames with glazing bars), four of
  those to a region. In the Netherlands, Belgium and Luxembourg narrow, deep houses and flats up to
  about six floors turn a steep gable to the street, finished as a stepped or neck gable, and
  keep a skateable roof behind it; sheds are corrugated, a brick warehouse with arched
  windows, tilt-up concrete with a roller door, or blockwork with a clerestory; each house finish has
  four window layouts. What's on top (`src/world/rooftop.ts`) goes with the design: setback tiers in
  the building's own facade, spires, crowns of fins and masts on towers; a mansard with dormers and
  chimney stacks on Haussmann flats; a wooden water tank on legs and a cornice on walk-ups; tanks,
  stair boxes and air-con on blocks; solar water heaters on hot-country stucco, planters and little
  trees elsewhere; sawtooth north-light roofs and vents on sheds. The big pieces are solid (a
  mansard and a sawtooth are ramps). What stands out from the walls (`src/world/walldecor.ts`)
  goes with the design too: balconies (a full-width run with solid or glass parapets on modern
  flats, a stack per bay on stucco and blocks), oriels up British and American walk-ups, bay
  windows on houses, round corner turrets with a slate cone or a copper dome on Haussmann, deco
  and walk-up corners, vertical fins and entrance canopies on towers, loading canopies on sheds,
  and a granite plinth. They're placed after every building is down, so each checks there's open
  air in front of the wall rather than the building next door; balconies and canopies are decks
  you can land on and pass under; heights come from OSM tags or are estimated from building
  type and neighbourhood density (a plain building out on its own stays low; a small one called a
  tower, torre or Turm is slender and tall and built in stone, as San Gimignano's are; a stone
  or defensive tower is never mistaken for a radio mast). A telescope or observatory is a white
  drum under a white dome. In Europe most low blocks of flats carry a pitched roof (three in four
  in Germany, Austria and Switzerland, where the flats are rendered with shutters, not Parisian or
  New York brick). Bridges become decks you can skate over *and under*
  (`src/world/bridges.ts`): a deck comes down where it meets a street, or where it meets nothing and
  isn't running into a building (a footbridge into a mall stays up); one too short to come down at
  a ridable grade stays up and the street, path or flight of stairs it meets climbs to it instead,
  carrying on along the way ahead if one piece isn't long enough; and nowhere along the deck
  network is steeper than you could ride (30% on foot, 12% for traffic, stairs at a stair's pitch).
  A bridge over water takes its ends' heights from the street just past the bank (the bank's own
  edge is already cut away for the water) and eases between them, never toward the bed below. Canals
  and narrow rivers aren't flattened to their lowest shore: each stretch sits 0.6 m below its nearby
  banks, stepping down gently along the channel, so a canal through raised streets keeps its bridges
  at street level (in Amsterdam, sunken canal bridges went from 104 of 133 to 1; Paris 20 of 25 to 3).
  Where streets and buildings line most of a canal's or river's banks (Amsterdam's grachten, the
  Seine, Dotonbori, Venice) it sits 1.3 m down instead, behind a vertical stone quay wall
  (`src/world/quays.ts`) along the mapped edge of the water, with a pale coping you can grind and
  wall-ride below; the cut reaches 2.2 m past the edge so the 4 m grid's sloping bank is under
  water at the wall, and a strip of pavement in the ground's own texture carries the street to it.
  Walls stop under bridges and where a house stands on the water.
  Water and other areas that run off the downloaded box are closed round the outside of the square;
  a water outline that then takes in most of the streets and buildings is inside out and is flipped.
  Lakes, harbours and open sea stay one flat level. A long, mostly-wet road (a causeway or a
  waterfront highway the map draws over water) is treated as a bridge deck, so it stays up instead
  of sinking; bridge rails that nearly meet are joined into one continuous rail. A bridge mapped as
  a bare line bank to bank (Moscow's Bolshoy Moskvoretsky is two points) gets a point every 6 m
  first, so it can arch over the river instead of lying flat on it; and a sidewalk tagged as bridge
  along a bridge's whole approach, beside a roadway that's mapped on the ground (Vasilyevsky Spusk),
  comes down onto the ground with the street instead of hanging in the air for 150 m.
  A street that crosses a river or canal the map doesn't tag as a bridge (the Shibuya River under
  its little road bridges) becomes a bridge over that stretch, as long as there's water on both
  sides of it; a building mapped across a street (a gate block, a station concourse) is lifted to
  stand on the street instead of walling it off. If the street is only a small part of what's under it (a drop-off
  lane through the corner of a convention centre), the building keeps its ground floor, with a way cut through it for
  the street (`undercut` in `src/world/buildings.ts`, with the `polygon-clipping` package).
  Streets are graded (`gradeRoads` in `src/world/ground.ts`): elevation tiles are coarse and noisy,
  so each street's height profile is smoothed along its length (water left out of it) and the
  ground under it, fading out a few metres either side, follows that, so streets don't roll up and
  down every block. Roads, paths and railways stop at the square's edge. Roofs are drawn from both
  sides, so eaves, canopies and parts raised over an arch don't vanish when you look up at them; a
  roof mapped high up (a palace's roofs in pieces) is a plain roof rather than an awning on posts.
  Which ways meet comes from shared OSM nodes; the bundled preset maps drop node ids to save space,
  so they're rebuilt from shared coordinates. Towers mapped from an upper floor
  (`building:min_level`) sit on the podium under them, or on the ground if none is mapped, and the
  slivers left where the square's edge cuts a building are dropped. The ground is
  a painted texture with roads, lane markings, zebra crossings and parking stalls (and, with LIGHT
  GRAPHICS, the buildings' shadows).
  Collision is a height field over a spatial grid, as in the original engine, extended with decks,
  arbitrary-angle walls and moving car roofs.
  Raised streets and paths take their height at each point of the map, and get more points wherever
  the ground comes up through them in between (`overGround`), so a street climbing to a bridge is
  never lost under a rise; where the ground steps up like a wall they ramp up to it.
- **Sunlight** (`src/render/sunlight.ts`, `castshadow.ts`): buildings, trees, railings and lamps throw
  hard-edged shadows on streets, walls and people, by sun and by moon. The city isn't drawn again from
  the sun every frame: the whole square is done once as it loads, a sharp picture of the 190 m round
  the skater (120 m on LOW) is redone every dozen metres, over several frames and swapped in when it's
  finished, and only the skater's own silhouette is made each frame. Every cel-shaded surface looks
  itself up in one of them. Cars, trains and everyone on foot are plain solids pressed flat along the
  sun's rays, two draw calls in all. Indoors it fades out for the room's own lamps. PERFORMANCE MODE goes
  without, and paints the shadows on the ground instead. The air glows a little toward the sun
  (`post.ts`), using the depth the ink lines already read.
- **Lines** (`src/world/lines.ts`, scored by `src/game/gaps.ts`): roof-to-roof runs with lift rails,
  aimed pads, wires and rails back down, built before the rest of the kit so they get first pick of space.
- **Skate kit** (`src/world/skatekit.ts`): procedurally placed on top of the real layout — handrails
  on stairs, guard rails along sidewalks, ledges and rails on pedestrian streets, funboxes and
  kickers in plazas and car parks, mini bowls in parks, quarter pipes against long blank walls,
  bank ramps to low roofs, spring pads to taller ones, rooftop kickers and wires across streets, and
  every train line as two very long rails (one grind line on each steel rail), laid on the ground between the map's points so they never dip into a rise. Facade edges are wall-rideable; roof edges are grindable.
  A flood fill over the square then finds ground you can drop into but not climb out of (stadium
  bowls, walled courtyards) and puts green escape pads there, each aimed to throw you over the
  lowest way out. That fill runs on a 2.5 m grid, so a riad patio or a pocket between two blocks
  can slip through it; while you're on the ground, `src/game/trapcheck.ts` runs a 0.5 m flood fill
  around you, and if there's no way out on foot, jump throws you over the lowest wall (and so does
  pushing around in there for three seconds).
  Mapped buildings still overlap and leave slivers between walls, so the skater is also watched
  (`src/game/skater.ts`): steer for 2.5 s without getting anywhere with hardly a way out, and you're
  lifted to the nearest roomy open ground. When walls squeeze the chase camera against your back
  it widens its lens (zooms out) and lifts only a little, rather than swinging overhead. The boom
  pulls in quickly when a wall slides behind you and lets out slowly, and the yaw follows your
  heading on a critically damped spring, so bounces and tight corners don't jerk the view
  (`src/game/camera.ts`).
- **Mending** (`src/geo/mend.ts`): OSM splits viaducts and skywalks into many pieces whose tags
  don't always agree. Before decks are lifted, connectors between decks become decks, dangling
  deck ends facing each other across a small gap get joined, rail viaduct ends stay up where
  parallel viaduct track carries on, and short rail bridges between ground-level track span level
  instead of humping up and down. Track tagged only with a station floor (`level=2`, as on
  Shibuya's Yamanote line) is raised where it runs through a station, and subway lines on a
  viaduct (`bridge=viaduct`, Tokyo's Ginza line) are no longer mistaken for tunnels.
- **Sharp ground** (`NearGround` in `src/world/ground.ts`): the whole square is painted once into
  one texture, and a 3×3 ring of 120 m tiles around the skater is repainted at about 10 px/m a
  slice at a time as you move, so kerbs, markings and paving stay crisp underfoot. A worker does the
  painting (`src/world/groundworker.ts`, out of `groundart.ts`) and sends back the dots, smaller copies and
  all; where there can't be one (`?inkworker=0`), it's done here.
- **Street clutter** (`src/sim/clutter.ts`): 31 kinds of object, placed from OSM points (benches,
  bins, hydrants, bollards, post boxes, vending machines, phones, bike parking, café terraces,
  shops, markets, recycling, bus stops) and scattered along pavements, footways and parks with a
  regional mix (fewer bins in Japan, more hydrants in North America). Loose ones tumble, roll,
  bounce, crush or smash; fixed ones are grindable or spray, drop and ring when hit.
- **Density** (`src/sim/density.ts`): no head counts exist in OSM, so busyness is estimated per 50 m
  cell from floor area (footprint × storeys) and nearby shops, food, stations and bus stops.
- **Traffic** (`src/sim/traffic.ts`): every drivable way becomes lanes (two per direction on big
  roads) on the correct side of the road for the country. Mapped streets are often untidy, so
  `src/sim/lanes.ts` tidies them first: loose ends are joined up, the bits of one junction grouped,
  lanes drawn twice dropped, lanes moved round (or closed off at) anything standing in them, and
  their ends pulled back clear of crossing traffic and behind zebra crossings. Turns are smooth
  curves, and any two that cross know where. Drivers look along their whole route: they keep a gap
  that grows with speed, slow for bends, give way by road size and turn (oncoming traffic first when
  turning across it), don't enter a junction they can't leave, change lanes, indicate, and show
  brake lights. They stop for people and trains, go round someone standing in the road if there's
  room, and brake hard (screech, tyre smoke, horn) for a skater in their path. Only the
  neighbourhood around the player is simulated, at a density from road class × the density map.
- **Trains** (`src/sim/trains.ts`): mapped tracks above ground are strung into lines, and up to
  eight trains (four on low quality) run on them, of the kind the track is for: trams, metros,
  commuter trains, goods trains, monorails and little park trains. They slow for bends, stop at
  stations, turn round at the end of a line and wait for each other where lines cross; at night
  their windows are lit. They sound a horn or bell and brake for whoever is on the track, but a
  heavy train needs room to stop, and being hit throws you. Land on a roof to ride it (TRAIN SURF),
  let one just miss you (CLOSE CALL), or hang on behind with HITCH.
- **Boats** (`src/sim/boats.ts`, models in `src/sim/boatkit.ts`): any water big enough has boats of
  the sort that belong on it. Swans, rowing boats, canoes and dinghies on a park's lake; tour boats,
  taxis, barges and tugs on a river; yachts, ferries, trawlers, jet skis and a container ship at sea;
  gondolas in Venice, longtails in South-East Asia, junks round the South China Sea, dhows from East
  Africa to India, paddle steamers on American rivers. A 2 m chart of the water gives the room round
  every point (off banks, quays and piers) and the height under every bridge. Boats feel ahead over
  it for the clearest way, keep to the right, keep off each other, and where the water ends turn
  round, or back out if there's no room. The number depends on the size of the water, the same on
  every device. Decks and roofs can be stood on (BOAT HOP), and they're a layer on the map.
- **Airports** (`src/world/airport.ts`, `src/sim/flights.ts`, `src/sim/planekit.ts`, `src/sim/taxi.ts`,
  `src/geo/aero.ts`): wherever the map has one. The runways are levelled and marked as real ones are
  (their own numbers, threshold bars, aiming points, tyre marks), with taxiways, holding lines and
  signs, aprons, lights after dark, windsocks, hangar doors and a control tower. Planes stand where
  the map has stands, as big as the stand and the runway allow, in seven kinds from a light aircraft
  to a four-engined jumbo, with steps, belt loaders, fuel trucks and jet bridges to skate on. Others
  land, turn off, taxi in, are pushed back, wait at the line and take off, along the mapped
  taxiways; where the airfield runs off the square they roll out over its edge. Wings and roofs
  carry you, a moving plane knocks you down, and the engines blow you backwards.
- **Flyovers**: a table of the world's paved and busy runways (`public/globe/runways.bin`, made by
  `tools/build_airports.py`) says which squares lie under an approach. Planes come over those as high
  as they would really be there. Everywhere has the odd light aircraft, and airliners drawing trails.
  PLANE on the street map's legend shows the ones in the square. **Try**: Maho Beach in the menu,
  where they come in low over the sand to a runway just across the road.
- **Going along for the ride** (`src/game/carry.ts`): any surface that moves says where it is, and
  whoever is standing on it is moved and turned with it: boats, car and train roofs, playground
  roundabouts, carousels, teacups, drop towers and the big wheel. Jump and you keep its speed, so
  you come down where you'd have stood.
- **Traffic lights** (`src/sim/signals.ts`): mapped signal nodes are matched to the junctions they
  guard (in vector-tile squares, which carry none, junctions of two main roads get lights); nearby
  junction nodes of one crossing share a controller that cycles green, amber and all-red for the
  main road's axis and then the cross street. Cars stop at the line on red (and on amber if they
  can), and the heads stand on poles at the kerb facing the traffic they hold.
- **Crowds** (`src/sim/crowd.ts`): pedestrians walk sidewalks, footways, shopping streets and park
  paths, thickest where the density map says. Skate at them and they dive aside, land in a heap, get
  up and carry on.
- **Gatherings** (`src/sim/gatherings.ts`): two to six per square, more in busier ones, placed on
  open, flat, traffic-free ground in plazas, pedestrian streets and parks, the kind drawn from a
  per-region mix. Each member has a role (clapper, b-boy, capoeirista, speaker on a crate, marcher
  with a placard, tai chi, drummer with a drum, dancer) with its own procedural moves; marches walk
  their pedestrian street up and back, or circle the plaza.
- **Everyday life** (`src/sim/life.ts`): up to ten more scenes per square from candidates in the
  map (random points in parks and on sand, pitches, plazas, café and bus-stop points, marketplaces
  and pedestrian streets, the dry side of a water edge, the garden side of small houses away from
  the street), each weighted by how likely it is at this hour and temperature and by region, with
  some variety and room between them. They run as gatherings with quiet roles: sitting on the
  ground or a stool (hips placed, thighs forward, knees twisted for cross-legged), lying on the
  back or front, running tag, dribbling and passing, a yoga sequence in time with the teacher,
  queueing, casting a rod. Their things (blankets, baskets, towels, parasols, cool boxes, tables,
  stools, mats, a chess table, market stalls, buckets, toys, balls, rods) are instanced and only
  drawn when the scene is out.
- **Locals** (`src/sim/locals.ts`): spots are found from the map (plaza and park centres, a stretch
  of footpath, the pavement of a street, the kerb at a crossing, outside a café, the water's edge,
  the foot of a tall facade, open land in the wilds); three to six characters are drawn from those
  that fit, weighted by region and time of day, each at most once, well apart. Each is its own
  jointed rig (same proportions as the crowd) with hand-built props and a scripted routine, and is
  only animated within 260 m. `?locals=juggler,kite` puts chosen ones near the start, for testing.
- **Rooms behind the windows** (`src/render/rooms.ts`, `src/render/windowscenes.ts`): interior
  mapping. Each facade texture is painted with a glass mask; the wall shader casts the view ray into
  a box room behind each 3 × 3.2 m bay. What's in the room is painted, not computed: a canvas
  drawing kit (`roompaint.ts`: two-tone shapes in ink, lit tubes, screens, holograms, plants,
  robots, sofas) draws the 24 room kits' back walls and furniture and the things that hang from
  ceilings (`roomkits.ts`) and the big rooms' (`bigart.ts`) into one mipmapped texture array
  (`roomart.ts`), a picture at a time while the map downloads. What glows is said by the paint
  alone: paint is kept under a brightness that only light is painted above, and the shader lights
  up whatever is over it. The shader adds what depends on the view: the floor (plates, planks, hex
  tiles, checks, mats, a lit grid, a dance floor, a pool), the ceiling and its lights, ink where the
  surfaces meet, the strip of light, shade in hard bands, what stands on cards at different depths,
  and the people (inked, two-tone, some with a visor, legs swinging as they go). Every bay may be
  mirrored, a kit has two versions, and each room's hues lean one of four ways. As a window shrinks
  to a few dozen pixels its room loses its ink and glare and the glass takes over, so a far tower
  stays calm. Rooms come in many sizes: a floor splits into rooms one, two, three or (in
  offices, open-plan with desks all along) six bays wide, and now and then a home is a loft two
  storeys high with a gallery and stairs. The room at a building's corner is one box placed by the corner
  itself (`world/cornerrooms.ts`), and both walls (and whatever cuts the corner off) look into it, so it's
  the same room with the same people as you go round, and through it you see out of the other wall's windows;
  a narrow building's end is one room with windows on three sides, a bay window or a turret has one room
  behind it, and a corner shop has its one front on both streets. Some buildings' lower floors open into big rooms
  instead, about forty kinds of them (`render/bigrooms.ts`): lobbies, hotel lobbies, banking halls,
  post offices, coworking floors, school cafeterias, gyms and classrooms, kindergartens, bistros,
  trattorias, noodle bars, cafés, pubs, diners, nightclubs, libraries, bookshops, supermarkets,
  boutiques, electronics shops, pharmacies, bakeries, salons, launderettes, museums, galleries,
  cinemas, theatres, assembly halls, gyms, dance studios, swimming pools, clinics and wards,
  station concourses, factories, warehouses, market halls, car showrooms and arcades. Each kind is
  a recipe (floor, ceiling, colours and strip of light, the picture that makes the place on the
  back wall and the one either side of it, three cards of what stands there and what the people on
  it do, how many bays wide and storeys high, what's on the floors above, other rooms that turn up
  in the same building, how many stay lit at night, how the windows are dressed), packed with the
  kits into a small float texture the shader reads, so one piece of code draws every
  room. `buildings.ts` picks the kind from what's mapped inside the footprint (a cinema,
  a pool, a bakery), else from the building itself, flags the wall with 1024 on its texture u and
  puts the kind in the wall colour's red below the 8-bit step. A shop or eatery with shop fronts
  shows through those instead: the shop windows' glass mask opens onto the shop inside. The sign
  says what's inside: every sign word the shop fronts paint (the international set and each
  locale's) maps to a room kind, so a BOULANGERIE has bread behind it and a ПИВО sign a bar; a
  building whose shop the map knows wears that kind's board (in the local word where there is one)
  over all its shop windows instead. The glass mask marks
  curtains and blinds in its green channel, so a big room takes the facade's own (one per window)
  down and dresses its windows alike: café curtains, blinds all at one height, frosted lower
  panes for a clinic or a pool, posters in a diner's or a supermarket's windows, clear glass for the rest.
  The slices of life go through the same shader as another fifty rows of that table: a floor, a
  ceiling, a strip of light, a kit's picture for the side walls, and up to four pictures of their
  own (the back wall, what stands halfway in, and who it's about in two poses that take turns),
  in a second texture array painted after the first. Their people, pets and props are in
  `roompeople.ts`: someone is posed by where their hands and feet are. They open the facade's
  curtains as a big room does, and stand near the glass, so they're seen from the street below. `?rooms=0` shows the old flat windows; `?scenes=all` puts a scene in
  every room that can have one, `?scenes=lab` (or `nosy`, `disco`, `dogtv`…) that one everywhere.
- **Home team** (`src/sim/locals.ts`): stadiums are `leisure=stadium` areas and `building=stadium`
  footprints; the team stands on a pitch inside one if there's open ground, otherwise out by the
  doors (clear of railway lines). `?locals=team` puts them near the start.
- **Street surfaces** (`src/world/surfaces.ts`): the map's `surface` and `smoothness` tags sort
  every road, path and plaza into smooth, paving, cobbles or loose ground, rasterised onto a 2 m
  grid. Smooth asphalt is fastest; paving rolls a touch slower; cobbles (setts) rattle the camera,
  roar under the wheels and cap your speed; gravel and dirt barely roll and kick up dust. The
  ground painter draws slabs, setts and gravel where they're mapped.
- **Shop signs** (`src/world/signs.ts`): named shops, cafés, bars and restaurants get a board with
  their real name over the shop front of the nearest wall, in the local script where it has one,
  lit at night. Dense squares map thousands (République about 3,600), so signs are cheap: the
  lettering is a one-byte mask (board, outline, letters) shelf-packed into shared atlases and the
  board colour is a vertex colour, about 15 KB of texture a sign; chains share one mask and keep
  one colour. Up to 1,500 are shown, taken a 60 m cell at a time across the whole square.
  In Japan, Korea, Hong Kong, Taiwan and China the facades above the shop fronts are signs as well:
  where named shops crowd (six or more in a 60 m cell), each also gets a tall blade sign standing
  out from the wall in vertical type (CJK characters upright, one under another), stacked up the
  building where they crowd, as on Center Gai, Dotonbori and Sai Yeung Choi Street (up to 1,200).
- **Billboards and screens** (`src/world/billboards.ts`): where shops, bars, theatres and sights
  crowd round a big crossing or square (Times Square, Shibuya, Dotonbori, Mong Kok, the Loop), the
  tall walls with the longest view across open ground carry lit billboards, up to 40 in the four
  busiest clusters, sized to the wall and stacked on the biggest. The ads are original: made-up
  brands, cans, bottles, phones, sneakers and faces with slogans in the local script. About half are
  video screens that cycle ads every five seconds and glow at night. Not in mainland Europe, whose
  old centres don't carry them. Each one keeps clear of whatever already stands out from the wall
  (balconies, bays, oriels, turrets, fins, canopies: every piece records its footprint with
  `world.addFacade`). It goes narrower, to one side or higher up if it has to, and otherwise skips
  that wall. Museum banners keep clear of all of them the same way.
- **Scaffolding** (`src/world/scaffold.ts`): about one in 45 ordinary mid-rise buildings in
  built-up areas (flats, terraces and stone blocks; never landmarks, glass towers or houses in
  the suburbs), up to 14 per map and 90 m apart, has a tube-and-plank scaffold up one street wall
  (only a wall facing a road, over open pavement; not courtyards or back alleys). It runs the whole
  wall or part of it, to the eaves or a few lifts short, and some are wrapped in netting. Every lift
  is a plank deck you can land on and ride under, and every guardrail is a grind rail: a ladder of
  lines up the facade to the roof. About half of the taller ones have a rubbish chute: a chain of
  orange and yellow tubes hung off the top lift into a skip on the pavement (the skip's rims are
  grindable, its load a ledge).
- **Banners** (`src/world/banners.ts`): museums, galleries, theatres, opera houses and libraries
  (found by name, or by a `tourism=museum|gallery` / `amenity=theatre|arts_centre|library` point
  inside them) hang two to four tall printed banners down their street front on brackets: a
  made-up exhibition or show in the local language and script (EXPOSITION · ÉCHOS, 特別展 · 光と影)
  over bold cel art, with dates. Up to ten buildings per map, all in one atlas.
- **Street works** (`src/world/streetworks.ts`): up to three short side streets are closed for road
  works (barriers and a no-entry sign at each end, a trench behind orange-and-white barrier boards
  whose tops are rails, steel plates, a heap of spoil, pipes, a small digger, cones you can scatter);
  up to four moving trucks stand in alleys and driveways by flats with the ramp down (a kicker), a
  sofa and boxes on the pavement; up to eight food trucks park on squares, in parks and car parks and
  on wide pedestrian streets (never on the tracks), hatch open, with tables and chairs out front, and
  their roofs are ledges; and every bike-share station the map marks (`amenity=bicycle_rental`) gets
  a dock of matching bikes in the region's colour with a kiosk and a grind rail along the bars.
  Closed streets drop out of the traffic network.
- **Roof terraces and gardens** (`src/world/rooftop.ts`): flat roofs of flats, walk-ups, housing
  blocks, hot-country houses and the odd hotel tower carry gardens of the region's kind: timber-decked
  terraces with tables under parasols and string lights; rooftop bars with a counter and stools
  (New York, Sydney); green sedum roofs with a gravel path (northern Europe); allotments of raised
  vegetable beds with bean canes, a shed and a water butt (Tokyo, Seoul, housing blocks); glasshouses
  (rooftop farms); and vine-covered pergolas (the Mediterranean, Latin America, the Middle East).
  Decks, beds, counters, sheds and glasshouse roofs are all solid and skateable.
- **Roofs** (`src/world/buildings.ts`): `roof:shape` is honoured: gabled and hipped (and mansard,
  gambrel, saltbox…) roofs go on any building whose footprint is close to a rectangle, pyramids,
  cones, domes and onions rise over rounder ones, all skateable. `roof:colour`, `roof:height` and
  `roof:levels` are used where mapped: a mapped `height` counts the roof, so the walls stop where
  it starts (Giza's pyramids are all roof), while a height worked out from `building:levels` is the
  walls alone. `roof:direction` and `roof:orientation=across` turn the ridge. With no colour mapped,
  `building:material` and `roof:material` pick one (brick, sandstone, copper green, slate, gold…).
- **3D buildings** (`src/geo/mapdata.ts`): landmarks mapped as `building:part`s (a nave, towers, a
  drum and dome, setbacks, the Colosseum's tiers) are built part by part, each with its own floor
  range (`min_height`), height and roof; the outline gives way to them where they cover it and
  hands down its colour, name and landmark look. The 4,000 biggest parts are kept (Times Square
  maps about 3,000: about 130 KB more to download and a third more vertices, about 10% more build
  time). Buildings run up to 850 m (Burj Khalifa). Masses with no floors inside (pyramids, tombs,
  obelisks, columns) get plain walls without windows, and `building=roof` canopies (petrol
  stations, market halls, beach kiosks) are striped fabric awnings on thin poles (a low tent peak on simple
  outlines, a scalloped valance round the edge) that you can skate on and under, at their
  mapped height or storeys, else one storey up (`layer` is ignored: it's map draw order, not height).
- **What a building is for** (`src/geo/mapdata.ts`, `src/world/civic.ts`): from its own tags
  (`building`, `amenity`, `shop`, `religion`), else from the grounds it stands on (school and
  hospital grounds, a petrol station's forecourt; a churchyard or mosque courtyard gives its use to
  its biggest building only) or a point inside it (a petrol station's point also claims the canopy
  and kiosk beside it). Churches get a steep gable roof and a bell tower at the west end with
  louvres, clock faces, a spire and a cross; mosques a dome on a drum and a minaret; petrol
  stations a canopy in the brand's two colours (picked from the brand name: a livery, no logos)
  over pump islands, with grindable edges and a price sign at the corner, and a fascia round the
  kiosk; schools warm brick tints, a clock over the front and a flagpole; hospitals white walls,
  red crosses and a helipad on a big flat roof; car parks open decks; fire stations red bay doors;
  supermarkets a big fascia over the front; greenhouses glass. Unmeasured ones get a height to
  suit (a one-storey petrol station, a two-storey fire station, a four-storey car park). Tower,
  minaret, pumps, islands and sign are solid.
- **The sea** (`src/world/ground.ts`): from negative heights in the elevation tiles and from the
  mapped coastline (`natural=coastline`, land on its left), which wins where the tiles are wrong
  near the shore (off Copacabana they read 20 m of dry land well out to sea).
- Land below sea level (Death Valley, Dead Sea resorts, Baku, Dutch polders) stays dry: where a good
  part of the mapped streets and buildings stand under zero, the heights are lifted before anything
  is taken for sea (`sunken` in `src/geo/bareearth.ts`). Squares across the date line join up (`wrapLon`).
- **Trees** (`src/world/props.ts`): mapped trees and woods follow `leaf_type` (conifers are stacked
  cones) and `leaf_cycle`; in the temperate belts, deciduous trees turn gold and red in autumn
  (September to November up north, March to May down south).
- **Gardens** (`src/world/props.ts`): houses get shrubs along their walls (some in flower: pink, white,
  yellow, lilac), the odd small tree in the yard, and sometimes a trimmed hedge along the side facing
  the street. The budget is shared over every house in the square, so a big suburb gets fewer shrubs
  a house rather than gardens only at one end.
- **Woods, grassland and wetland** (`src/world/props.ts`): woods of at least 1,500 m² are dense
  thickets of tall trees (thickest in the middle) with bushes along the edges. You can skate in
  and right through them over rough ground (slow, like a meadow), weaving between the trunks, which
  are solid; the inside is a "soft" surface that keeps lamps, cans, crowds and scenes out but lets
  the skater and camera pass (smaller woods, parks and lawns keep a few trees you weave between). Wild grassland, meadows and scrub grow
  clumps of long grass, and wetlands (`wetland=*`) grow reeds, with a few trees in swamps and
  mangroves; both roll slow, like loose ground.
- **Streetlights** (`src/world/props.ts`): mapped lamps, plus lamps every 24–30 m along streets
  tagged `lit=yes` where no lamp is mapped nearby (streets tagged `lit=no` stay dark). At night each
  throws a warm pool of light on the pavement.
- **Neighbourhoods** (`src/sim/districts.ts`): `place=neighbourhood`, `quarter`, `suburb` and so on,
  fetched from a little beyond the square. The finest level with at least two names nearby is used;
  its name sits under the street name, and skating into a new one flashes a title card.
- **Tall structures and public art** (`src/world/mapfeatures.ts`): `man_made` cranes (a lattice mast,
  a jib to skate out along with grindable chords, and pendant wires to grind down), water towers
  (wooden tanks on New York roofs, steel tanks on legs elsewhere), chimneys, striped lighthouses
  with a sweeping beam at night, lattice and TV towers, guyed masts (the guy wires grind), windmills
  with turning sails, and cooling towers. Rooftop antennas stay small. A spring pad at the foot of
  each crane, water tower, lighthouse and windmill launches you onto its jib or gallery. Statues
  and busts (bronze or stone) and abstract sculptures stand on plinths with grindable coping (a
  statue mapped as a footprint 6 m or more across is a monument: a wide grindable step, a tall
  pedestal and a figure to match, like the Marianne on Place de la République), as do
  obelisks (`man_made=obelisk`, at their mapped height: the Washington Monument, Buenos Aires'
  Obelisco), memorial stones, crosses and columns topped with a figure (`historic=monument` and
  `memorial` points);
  mapped murals are painted on the nearest wall, and the walls around them are favoured for
  graffiti. `?features=demo` plants one of each structure near the start.
- **Load profile** (`src/core/prof.ts`): add `?prof` to the URL to print how long each stage of
  building a square took (it's also on `window.prof`). In Shibuya the build went from 6.0 s to
  3.9 s of work after the first round of fixes: street clutter cached its object sizes instead of
  rebuilding each model per item (1.5 s → 0.05 s), land cover is classified on a coarse grid and
  only refined at the edges, the elevation tiles download alongside the map, and the ground is
  painted a step at a time so the loading bar keeps moving.
- **Regions** (`src/geo/region.ts`, `src/geo/country.ts`): the country the square is in picks one
  of about forty regional profiles (Eastern Europe & Russia, France, the Balkans, Egypt, the Gulf,
  West, East and Southern Africa, Brazil, the Andes, Hong Kong, Korea, Taiwan, New Zealand, …),
  each a variation on one of thirteen broad families that the music, sports and gatherings key on.
  They set the local flavour: house walls (clapboard, render, bare brick, timber dachas, Japanese
  panel), roof pitch, tile or tin roofs (Moscow's green tin, Paris's grey zinc), flat-roofed houses,
  wall and roof colours, the traffic mix (kei cars, pickups, tuk-tuks, scooters, matatus, London
  cabs) and taxi, bus and minibus colours (Moscow's yellow taxis, Hong Kong's red ones, Lagos's
  yellow danfos). Within about 25 km of a border the neighbour's character is blended in. The
  country comes from a 0.05° grid of Natural Earth's country outlines (public domain), built by
  `tools/build_countries.py` into `src/geo/countrygrid.ts` (about 185 KB gzipped, loaded as its own chunk
  before the first city is built; until then, and in the tools, coarse lat/lon boxes stand in).
  Shop-sign language follows the country too, with Quebec, Switzerland and Belgium split by
  language area. Add `?region=ru` (or a family such as `japan`, `uk`, `med`) to the URL to try
  another profile's look anywhere.
- **What the map itself says** (`localRegion` in `src/world/buildings.ts`, `src/geo/brands.ts`):
  the profile then leans toward the square's own tags. Where 25 or more buildings carry
  `building:material` or `building:colour` (15 for `roof:colour`), the untagged ones take after
  them, so a city mapped mostly in brick builds its unmapped houses in brick too. Real chains wear
  their own colours on their shop signs, petrol station canopies and supermarket fascias (Shell,
  Лукойл, Пятёрочка, Tesco, 7-Eleven, OXXO, McDonald's and about 150 more, matched on `brand=`
  or the name), and a shop mapped with only a brand still gets its sign. The bus routes through
  the square are fetched as tags only: where most are run by an operator whose livery is part of
  the city's look (London Buses red, RATP white and green, BVG yellow, Mumbai's BEST red, KMB,
  Toei, SL…), the buses wear it.
- **Past the edge, as a sketch** (`src/world/sketchring.ts`, off unless the link has `edge=sketch`,
  as it costs about 5% of a frame everywhere): the map and the topography already
  reach 40 m past the square, so that strip is drawn as paper-toned blocks and ink lines breaking up
  into strokes (a blueprint at night), and the last 7 m of the square turn to paper to meet it
  (`src/render/post.ts`); you keep your colours. It is 60,000 to 100,000 triangles in four meshes,
  one a side, adds 0.1-0.2 s to a load, and nothing in it collides.
- **Wind** (`src/render/wind.ts`): one breeze to a square, with gusts that travel. Treetops lean and shiver, long grass,
  reeds and crops bow in waves, flags and bunting (`src/world/flags.ts`) stream out, the shadows of clouds slide over
  streets, roofs and hills (`sunlight.ts`), and a white line with a curl in it marks a gust here and there. It carries
  what's in season (`src/world/drift.ts`): gold leaves in autumn, blossom in spring, seeds over summer meadows, snow on the
  slopes, else a few green leaves, thicker the more trees there are, and flung aside as you skate through. All of it is
  worked out on the GPU, about 3% of a frame at the most. `?drift=autumn|petals|seeds|snow|leaves` for another season,
  `?wind=0` and `?clouds=0` for none.
- **Showers** (`src/sim/weather.ts`, `src/render/wet.ts`): every 10 minutes or so in the wet tropics to every 30 where
  it's dry, the clouds close over, it pours for a minute, and it's gone. Umbrellas go up, wheels throw up spray, and puddles
  spread over whatever's paved and take two minutes to dry; by day there's a rainbow opposite the sun. What's in a
  puddle is what's really there: the ground only marks where the water is, and the last pass over the picture follows the
  light back from those pixels, through the picture's own depths, to the neon, the windows and you. 3–5% of a frame while
  it's wet and nothing when it's dry. RAIN in the settings; off to begin with on phones. `?rain=1` for one right
  away, `?rain=0` for none. Snowy places have snow in the air instead.
- **Flocks, steam, fireflies**: pigeons by the squareful (`src/sim/flocks.ts`, up to eight flocks of 15–34 on the bigger
  squares and city parks) peck about till you come through too fast, then go up all at once, wheel round over the roofs and come down
  again when it's quiet. Steam comes up through iron covers in the streets of built-up towns that aren't hot all year
  (`src/world/steam.ts`, up to 44 of them). After dark there are fireflies over long grass, in parks, under trees and by
  marshes (`src/sim/fireflies.ts`), except in the far north and where there's snow. The same on every quality setting.
- **Wildlife** (`src/sim/fauna.ts`): groups of local animals in parks, woods, fields, beaches and
  ponds, about one group per 3000 m² of green or blue, up to 260 animals (130 on low quality): geese,
  raccoons and turtles in New York, hedgehogs and herons in London, sika deer and tanuki in Japan,
  kangaroos and ibis in Australia, peacocks, cows and donkeys in Delhi, baboons, flamingos and storks
  in Nairobi, coatis, iguanas and llamas in Latin America, 50 species in all. Each region's own list
  is topped up from a per-family extra list in `fauna.ts`. Every species is an instanced body mesh
  and an instanced limb mesh, twice over: coarser shapes for the whole map and rounder ones for the
  animals near you (within 15–45 m, further for bigger ones). QUALITY sets how round both are
  (`ANIMAL_DETAIL`) and changes them at once. 260 animals on HIGH come to about 280–330k triangles
  and 0.1–0.2 ms of CPU a frame on average, with odd frames of 1–2 ms. They graze and wander;
  skate at them and birds take off and land elsewhere, ducks paddle off, deer bound away and dogs
  chase you for a bit. Beaches have their own on top of that, the same number on every quality setting, by how much
  shore there is: sandpipers that run down after each wave and back up ahead of the next, gulls (more of them
  overhead), pelicans, crabs, shells and starfish, and seals away from the tropics.
- **How the skater moves** (`src/game/anim.ts`): every joint's on a spring chasing a pose, so one move runs into the next. Strides
  push out and fold in again, hard turns are carved with a hand out, a long fall has the arms and legs going until the ground's
  near, a landing's taken as deep as it was high (`landing`), and coming off (`stun`) is a trip, hands and knees or the seat of
  your trousers, and up. The crews and the writers move by the same code. Passers-by turn to watch you, start if you're close,
  and get up by stages when they've dived; cars squat, dive and lean on their springs (`traffic.ts`); animals gallop.
- **Nothing in the ground** (`src/game/contact.ts`): poses are made for flat ground, so once one's struck the feet, knees, hands,
  seat and head are checked against what's under them and the body's moved square to the slope until none of it's inside.
  Loose things rest on the slope they're on (`clutter.ts` `support`), spray cans are hung clear of whatever's there
  (`graffiti.ts` `room`), a tree or a lamp in the way of a ramp goes (`clearRamps`), and passers-by and crews step round things.
- **What people do indoors** (`src/sim/acts.ts`): a round of doings for each part in each sort of room (eating, reading, serving,
  cooking, packing, playing the machines, dancing on the beat), one at a time in an order of their own. It only says where the
  joints should be; `easePose` in `crowd.ts` gets them there, so nothing snaps. Basketball's played for baskets (`shoot`), and
  whoever's watching joins in. What's in their hands is said there too (`held`), and drawn from `handheld.ts`:
  forks, books, pans, popcorn, a mesh to a kind, for those near enough to see. Ceiling fans and records are `spins` in a room's `Kit`: one mesh to a kind, turned only while the room's drawn.
- **Who and what moves behind the windows** (`src/render/roomfolk.ts`, `roomlive.ts`): the people in ordinary rooms and shops are
  painted by the same kit as the slices of life, a few frames to a pose, tops in pure green and legs in pure blue for the wall
  shader to dye. Nothing's painted twice to make a picture move: a table says which part of it turns, scrolls, sways or
  flickers, and `live()` in `rooms.ts` looks that part up a little to one side. Curtains glow with their own room's light.
  What's coded in a wall's colour is read from a flat varying (`vWallC`): blended across the wall, its last bits come out as noise.
- **What the wheels kick up** (`src/game/scuff.ts`, `src/render/kick.ts`): dust, blades of grass, pebbles, spray, and the marks left
  behind. What's underfoot is read off the ground's own paint (`World.paint`, 2 m a square), so it's the right stuff in the right
  colour anywhere. Puffs are drawn twice, ink and then paint, so a heap of them has one outline; they break up, never fade.
- **Gamepads** (`src/core/input.ts`, `src/ui/padnav.ts`, `src/ui/padkeys.ts`): menus don't know about the pad. `PadNav` finds whatever
  can be clicked on the screen in front and moves a ring between them by where they are, so a new button needs nothing done for it
  unless it isn't a `button`, `a`, `input` or `.chip` (then `role="button"` or `data-nav`). Which screen's in front, and what its other
  buttons do, is `padUi` in `main.ts`. Buttons go by position; `PadState.name` says what to call them.
- **Getting skaters to join you** (`src/game/recruits.ts`, `src/game/mates.ts`): everybody in the crews has a name (the town's
  writers' first) and a favour to ask: their mark put up somewhere high (`Graffiti.spare`: walls nobody else is using), three to five
  things fetched from where cans would be, or their picture taken (`PhotoQuests.portrait`). Do it and they're yours in that square,
  three at a time. In GAME mode `Graffiti.gate` makes about one wall in seven need them, the same share of every kind (tags, pieces,
  rooftops) and spread over the square, and the crown three; never more than the square has to offer, and anything painted already is
  left alone. The field guide keeps everyone who's ever joined (`Guide.befriend`), free skate's too. They don't steer: you
  leave a trail of where you were and what you were doing, and they ride it, alongside in the open and in a line on rails and walls.
- **Doing a piece** (`src/game/piece.ts` for the rules, `graffiti.ts` for the paint, `hud.ts` for the strip): a few stages in time
  to the tune, dealt out differently each time: SHAKE IT (tap fast), SKETCH (push the way the arrows point), FILL (hold, and
  let go at the end), OUTLINE (taps, on the beat and off it), and SIGN IT, one big one to finish. A street wall gets two and
  the signature, somewhere high three, the top of the square four, and the patterns get trickier on the way up; the same
  stages are never dealt twice running. The paint goes on in coats to match (chalk lines, flat colour, the finished thing),
  the skater has a stance for each (`painting` in `anim.ts`) and moves along the wall with the can, and the camera stands off
  to one side (`scene` in `camera.ts`). Very fast tunes are counted in half time. JUMP leaves it, and you keep the paint.
- **Graffiti** (`src/game/graffiti.ts`, `tagdesign.ts`, `src/ui/tagmaker.ts`): spots are picked
  from building walls that face open, reachable ground near a street, and from flat roofs, spaced
  out and seeded by the location. Tags and pieces are drawn on canvases from your design and
  revealed on the wall by a spray-wipe shader as you paint.
- **Walkman** (`src/audio/tracks.ts`, `tracks2.ts`, `tracks3.ts`, `tracks4.ts`, `src/ui/walkman.ts`): thirty original tunes
  hand-written in the engine's grid tracker notation. Side A: breakbeat funk, street-parade samba
  funk, electro funk, dusty hip-hop, taiko-and-koto breaks, big beat, a Hijaz darbuka shuffle with oud
  and ney, four-on-the-floor acid electro, afrobeat with agogo, djembe and kalimba, and city pop with
  gamelan and erhu. Side B is double funky: P-funk, disco funk, lowrider G-funk, Latin boogaloo,
  Minneapolis funk, hard funk on the one, and more, on a funk section of its own (clavinet, drawbar
  organ, Moog bass, talk box, cowbell, congas) with whole sung and shouted lines rather than single
  words. Side C is five tunes in the Jet Set Radio manner of Hideki Naganuma (Sneaker Scramble,
  Rooftop Reckoning, Graffiti Groove Patrol, Concrete Jungle Jive, Tokyo Tollbooth): jumpy
  breakbeats with ghost snares, chopped funk-guitar and wah loops (two-bar 120 BPM loops cut into
  eighth-note slices), a rubbery stand-up bass, scat chops, scratches and sax, flute or vibes hooks,
  on a crate of samples of its own (`tools/build_hiphop_samples.py`). Side D takes that manner
  flat out and toward hip-hop at 152–172 BPM (Turnstile Hop, Block Party Panic, Talkbox Turnpike,
  Crossfader Chaos, Last Train Loco): breaks chopped and stuttered over hard programmed drums,
  sixteenth-note basses, stabs, shouted chops traded with scratches, and a scratch break in every
  tune. Each Side D tune plays a crate of its own that no other tune on the tape touches: its own
  voices, scratch record, break, drum kit, bass and keys (`tools/build_side_d_samples.py` for the
  recordings, pre-pitched so the loops land in key at the song's tempo; `src/audio/samples4.ts`
  for the synth voices). Every tune on the tape also has chopped vocals in its breaks and closing
  section (`src/audio/chops.ts`): one of its own voices cut to a 32nd note, gated and re-triggered
  in rhythm, stepped up a scale, stuttered and answered by the whole phrase. The tracker writes these
  as `name^n>m@c~s` (shift n semitones, start m/100 s in, clip to c 32nds, stutter s times). Each tune
  chops only voices that no other tune uses. Side C's verses also get worded call-outs (Kenney's CC0
  voiceover packs and CC0 Freesound takes) on top of its scat. Everything plays through the synthesized instruments and CC0 samples
  (`tools/build_regional_samples.py`; the vocal phrases are cut by `tools/build_vocal_phrases.py`).
  The samples load as Ogg Opus (`tools/encode_samples.py`: 3.5 MB instead of 26.5 MB of WAV);
  a browser whose Web Audio can't decode Opus (Safari before 18.4) gets the WAVs instead.
  The tape order is random but leans toward the region: a weighted shuffle draws each region's
  favourite tunes (`REGION_TRACKS`) three times as readily, so they tend to come up early; the queue is
  re-dealt for the new region when you skate somewhere else (the tune playing carries on), and the
  tape reshuffles when it runs out rather than repeating the same order.
  The tape is mixed ahead of time so a slow frame can't be heard (`src/audio/bounce.ts`): the sequencer
  hands the next ten seconds or so of notes to an `OfflineAudioContext` with the same mixer, echo and
  reverb, and plays the finished stretch as one sound. Only the first bars of a tune are played note by
  note; if a stretch isn't ready in time those go on (half a second is queued) and the next gets a longer
  start. The reverb is loaded in slices so setting up never holds a frame for more than a few ms. Boom
  boxes work the same way. On phones the output buffer is 50 ms instead of the browser's smallest, and
  loops and the indoor echo stop being computed when they're silent.
  The select screen has its own music deck in the bottom corner (`src/ui/menudeck.ts`), playing the
  same tape while you pick a place, so the tune carries straight on into the skate: play / pause,
  skip (or T / RB), a level meter, and a track list by side to cue any tune or reshuffle. Switching it
  off there is remembered; a shared link that drops you straight into a square skips the menu music. Sound effects never reuse a sample the tunes play (horns,
  claps, crowd, shouts and scratches each have an effect-only version), so a trick never sounds like
  part of the song.
- **Boom boxes** (`src/sim/boomboxes.ts`, `src/audio/boombox.ts`): a second sequencer with a mixer of
  its own plays the nearest one, joining its tune part way through; a band-pass, some grit, distance
  and the camera's side of it shape the sound, and `standBack` turns the Walkman down to match. Only
  one plays at a time, it keeps quiet while you spray a piece, and it follows the music volume. On
  foot they use the crowd's pavements, on skates the crews' streets (`src/sim/streets.ts`, which
  leaves out paths mapped through buildings).
- **Faces** (`src/game/face.ts`): a face is a list of flat shapes in ink, shade, white and light, on a
  rounded head narrowing to the jaw. The crew have the lot: a block of ink shadow over the eyes, cut
  differently for each of them, with only the eyes, brows and a seam or two lit in it. Everyone else
  has `aug` set to `none` (a drawn face), `some` (lit irises and one seam) or, now and then, `full`.
  Skaters paint the shapes on a small texture per expression, which says what goes where rather than
  what colour it is, and the material colours it in. The crowd has the same shapes as triangles baked on its
  instanced head, and the light as a few extra instanced meshes over the top of it, near ones only
  (about 1 in 6 wear some, 1 in 30 the full thing).
- **Other skaters** (`src/sim/gangs.ts`): the rideable ways (no motorways, steps or rough surfaces)
  are split at shared OSM nodes into a graph; each crew's leader rides it keeping right, choosing
  turns weighted towards straight on and busy streets, and the others follow its trail at their own
  distance and offset, swerving round you. Each rider stands on the ground under its own wheels (the
  trail's height is only known at the mapped nodes), eased over kerbs, unless that's more than 2.5 m
  off the trail (a bridge deck, a road below). The number of crews comes from the square's overall
  floor-area ratio (see Density). Only the nearest eight are drawn.
- **GPS track** (`src/game/route.ts`): a point every 4 m (or 10 s), a new segment after a rescue or
  a respawn, thinned past 6000 points; saved in `localStorage` every 30 s, on pause and on leaving.

### What's this?

Pause and choose **WHAT'S THIS?**, then tap anything in the frozen view; or, on a touch screen, hold a
finger still on the view (closing the card puts you straight back to skating); or open the street map,
press **?** and tap the map. A card shows what's really there: the name and address from
OpenStreetMap's Nominatim, the Wikipedia summary when the place has an article (from its OSM
`wikipedia`/`wikidata` tags, else the nearest article within ~70 m), photos taken there from Wikimedia
Commons, nearby articles, and links to Wikipedia, Google Maps and OpenStreetMap. Nothing is fetched
until you ask.

### Stamina, sound and favourites

- **Boosting is hardware** (`src/game/booster.ts`): a pod strapped to each calf swings its fins out,
  a thruster bell slides from each heel and lights, energy runs down the legs, and rings of light
  fly off as the jets catch. The skater stops pushing and rides it, one foot ahead of the other,
  the boots going first and the body catching up. Jets burn in the wheels' colour, stutter when the
  tank is low, and cough out when it's empty. It all folds away again, and only the two pods cost
  anything to draw between boosts.
- Boost running dry leaves the skater **winded**: bent over, head down, arms slack, hands on knees
  when stopped, and a little slower until it recovers (boost comes back after a rest). Off the boost
  the skater tops out at 70% of full speed, for control; boost is where the speed is.
- **Sound** can be switched off completely in Settings (the music, effects and the audio engine's
  wake-up all stop), separately from the music and effects volumes.
- **Sync devices** (`src/cloud/`): optional, and only offered as the last row of Settings and a small line of text on the globe screen. Signing in with
  Google (Firebase) keeps your progress the same on every device you do it on: points and power-ups, tags,
  the uncovered map, the field guide, flair, secrets, favorites and their names, routes and your tag design
  (`keep.ts` lists what), the photo hunts you're on, where you left off in each square, who you skate as and how you like the
  controls. Graphics and sound settings, downloaded maps and pictures stay on each device. The save in the browser is
  still the one the game uses; the cloud has one document per player, and `merge.ts` puts the two together:
  what changed here since the last sync is added to what's there, so points earned on two devices add up,
  nothing is counted twice, and a star taken away goes everywhere (`node tools/test_merge.ts` tries it at
  random). What comes from the cloud is only taken in on the globe, before a square is loaded; while you
  skate, a sync just sends (on pausing, and when the game is put away). None of Firebase is downloaded until
  you open that page or have signed in. `src/cloud/config.ts` names the Firebase project (null: the row isn't
  there at all) and `firebase/firestore.rules` are its access rules: each player's save is theirs alone.
  `public/privacy.html` says what's kept; DELETE CLOUD SAVE removes the save and the account.
- **Players' photo hunts** (`src/game/hunts.ts`, `src/cloud/hunts.ts`): PHOTO HUNTS in the pause menu, CREATE A HUNT, and
  TRICK takes a photo from your own eyes, the way you're looking. Pick a clue, then post it for everyone (signed in,
  up to ten at a time) or send it to somebody in a link (no sign-in). A hunt is only numbers: where the camera was,
  which way it looked, a clue from a set list and a made-up name (SUGAR CORGI 90); whoever plays it draws the photo
  from their own copy of the square, so there's nothing to upload and nothing to moderate. START A HUNT starts one of those
  hidden in this square, people with cameras hand them out too, and the globe screen lists the latest from anywhere.
  Finding one pays the same as any photo, and whoever hid it sees how many have.
- **Landing** (`src/ui/landing.ts`): somebody who opens a link and has never been here gets a page with a picture of
  where it goes, what this is, and a button. The square's built behind it on their own device: its streets are roughed
  out as soon as the map arrives, then comes a screenshot from the spot in the link (or, for a photo to find, the photo).
  The button works from the start. That first visit is by daylight unless the link says otherwise; anyone who's been
  before goes straight in. `?landing` shows it regardless. `public/og.jpg` is the picture a chat shows beside any link
  (the site is static, so it's the same one for every place).
- **Sharing** (`src/game/sharelink.ts`): SHARE in the pause menu makes a link to this square with what you choose in it:
  game mode or free skate, starting right where you are, the time of day, your waypoint, the photo you're looking for.
  SEND… opens the phone's own share sheet (where the browser has one), EMAIL starts an email, COPY LINK copies it.
  What a link sets lasts for that visit: whoever opens it keeps their own settings.
- **http and https** (`src/cloud/carry.ts`): a browser keeps a separate store for each, so opening the http
  address hands what's saved there over to the https one and sends you to it. `?stay=1` stays put.
- **Favourites**: the card for any square you pick has a star; up to ten squares beyond the presets
  can be starred. A favourite's map data and terrain are saved on the device (Cache API) when you
  star it, or the first time you skate it, so it plays offline in the installed app. A saved copy
  isn't saved again on every load. The saved map always carries the buildings OpenStreetMap lacks
  (from Overture Maps): a full map that arrives in the background gets them before it replaces the
  copy, and favourites saved without them are completed on the globe screen when you're online. The
  last dozen squares you skated stay on the device too, quick maps included. One that came from the simpler tile map (when Overpass was busy)
  gets one short try at the full map each time you load it online. They're listed first in the preset
  menu, and **FAVORITE** is in the pause menu. ✎ on the card (or RENAME FAVORITE in the pause menu)
  gives one a name of your own, up to 40 characters: it shows on the globe screen, in the HUD and
  in YOUR WALLS and YOUR ROUTES. Clearing it brings the map's name back. Links you copy carry the
  map's name, not yours.
- Offline, links out to OpenStreetMap, Google Maps and Wikipedia are blocked with a notice rather
  than opening a dead page; on a touch screen they ask first.

Spring pads throw you the way you were going when you hit them (escape pads in courtyards keep
their aim at a landing spot).

**Hang glider:** in the air with room below (2.5 m or more), press jump again to open a hang
glider. Steer with the stick; it sinks about 1.6 m/s at 10 m/s, climbs in an updraft (see Up high), and boost dives it faster. Jump
again to let go; it folds away when you touch ground, a rail or a wall.

**Your location:** the ⌖ ME button by the search box asks the browser for your position and drops
the pin there. The position goes only where any picked spot goes: to the map and elevation servers
for that square, and into the link if you share it.

### Gates, courtyards and stadiums

A block built round a courtyard (a hole of 150 m² or more, in a building of 600 m² or more) gets a
**gate**: a 6 m tunnel cut through the footprint from the street to the middle, with a slab roof
you can skate over and under, so courtyards are no longer sealed pits
(`src/world/courtyards.ts`). **Stadiums** get a bowl: the mapped pitch (or the middle of the
footprint) is the field, ringed by stepped seating that climbs to a roof, with floodlight masts at
the corners and a gate through the stands to the pitch.

### Waiting for the map, or skipping it

The full map comes from free public servers that work each square out on request. They're sometimes slow
or turn requests away. The quick map is OpenStreetMap as Overture Maps republishes it each month:
ready-made tile files, read a piece at a time in a few seconds (3 MB for a small city, 12 for central Paris).

- **What the quick map has** (`src/geo/overture.ts`): buildings with their heights, roofs and 3D parts,
  streets with their real junctions, bridges, tunnels and surfaces, trees, lamps, crossings, water, and
  shop names from Overture's own list of places (sure ones only, 3 MB at most: past that, signs are made up).
  **What it lacks**: a good many walls and fences, some parks and pitches, coasters (only whole circuits
  are built, not the pieces it has), playground gear, some monuments, district names and bus colours.
- **By default the full map is waited for.** After 2 seconds the loading screen says which server is
  being asked and offers **PLAY THE QUICK MAP** (`src/geo/mapwait.ts`, `src/ui/mapbusy.ts`). Nothing
  of the quick map is downloaded until it's wanted. With no answer in two minutes it starts by itself,
  counted down for the last 20 seconds; KEEP WAITING gives the servers two more. Offline, it says so.
- **MAP DETAIL: QUICK** in the settings always skips the wait, unless the full map is already on the device.
  `?src=quick` does the same for one visit.
- **While skating on the quick map**, a note says so, and the pause menu has **TRY FOR THE FULL MAP**.
  The game also tries by itself after 1, 3 and 7 minutes, one round of the servers each time, then
  stops. When the full map arrives it's saved on the device and a banner offers **SWITCH NOW** (`1`) or
  **LATER** (`2`); later, it's in the pause menu, and it's used the next time the square loads.
- **Switching** rebuilds the square with you in the same place (or the nearest clear spot, if the full
  map has something there), with your points, power-ups, paint, style, route and waypoint.
- **Favourites** saved from the quick map are marked **QUICK** on the globe screen until the full
  one replaces it.

### Places inside their outlines

`src/geo/venues.ts` reads what kind of place a mapped outline is and `src/world/venues/` builds what
belongs there, to fit the outline, clear of streets, walks, buildings and mapped walls. Big pieces
and small ones are merged per patch of ground, and the small ones are dropped at a distance.

- **Skateparks** (`skatepark.ts`): bowls sunk into the ground (`src/world/pits.ts` cuts the hole),
  quarter pipes, funboxes, ledges, stairs and rails. Rolling over a lip drops you in.
- **Courts and fields** (`courts.ts`): `sport=` picks the lines and the kit: basketball, tennis,
  football, baseball, volleyball, handball, climbing and more, with fences, goals, bleachers and
  games going on. Nets and goal frames skate.
- **Swimming pools** (`pools.ts`): some full, some drained and skateable.
- **Building sites** (`sites.ts`): bare concrete floors and girders to ride up through, pipes,
  diggers, heaps of earth, hoardings, a crane.
- **Outdoor gyms and dog parks** (`yards.ts`): bars and benches in use; ramps, tunnels, and dogs.
- **Graveyards** (`yards.ts`): headstones in rows, vaults, trees, railings. Quiet: nothing there
  can be ground or scores.
- **Marinas** (`marina.ts`): a gangway down to floating docks, with sailing and motor boats moored
  along them; dock edges, gunwales and booms grind.
- **Farmland** (`farm.ts`): fields in strips of what grows in that part of the world (or the mapped
  `crop=`): corn three metres tall, wheat, sunflowers, lavender, rice, tulips, cabbages, pasture,
  stubble. Plants are only stood up near the skater, and bow down around them and in the way of the
  camera. Also vineyards with wires to grind, orchards, allotments with sheds, polytunnels, and
  farmyards with barns, silos, tractors and haystacks.

### Waterfalls

Rivers used to be levelled reach by reach, so a waterfall came out as a slope. Now a river with falls in
it steps down (`src/world/falls.ts`).

- **Where**: from the elevation data, wherever a river drops steeply along its course, and wherever the
  map marks a waterfall, weir or dam across it. A marked line decides where the edge is when the survey
  is vague about it. In a city it has to be on the map: over a harbour the survey sees the towers. Built
  waterfalls (fountains, the one in the mall) aren't counted.
- **What happens to the land**: each stretch between falls gets its own water level, the ramp the survey
  shows becomes a cliff, and the rock beside it is painted as rock. Streets keep their slope.
- **Small streams** aren't cut into the ground; where one comes down a steep face, the falling water
  follows the rock (Multnomah, Yosemite).
- **What you see and hear**: banded, streaked water that whitens on its way down, foam and spray at the
  foot, a rainbow by day at the biggest one, and a roar that gets deeper with size and louder as you get
  near. Falls are white lines on the map, and named ones introduce themselves with their height.
- **Going over**: you can. You land in the pool and are fished out as from any water. Boats and
  swimming animals keep away from the edge.
- **Try**: Niagara Falls in the menu (the Horseshoe, American and Bridal Veil falls, with Clifton Hill
  and Queen Victoria Park beside them), or search for Iguazu, High Force, Minnehaha, Rochester, Rhine
  Falls, Montmorency. Where the map and the survey disagree by a few hundred metres, as at Victoria
  Falls, only parts of the falls come out.

### Amusement parks

Parks everywhere come from the map (`src/geo/parks.ts`): the grounds (`tourism=theme_park`,
`leisure=water_park`), every piece of coaster track, slides, and rides by kind.

- **Ruins and digs** (`src/geo/ruins.ts`, `src/world/venues/ruins.ts`, `src/world/venues/digs.ts`): anything
  mapped as a ruin (`ruins=*`, `historic=ruins|tomb|temple|stoa…`, `building=ruins`), and what's plainly marked
  on the grounds of an archaeological site, is built as what's left of it: broken walls (level stretches grind,
  tall ones can be wallridden), houses down to their lower courses, columns and stumps, temples on their steps, stoas,
  theatres and amphitheatres, arches, tombs, stepped pyramids, ball courts, standing stones, burial mounds. The stone
  follows whoever built it (`historic:civilization`, or where on Earth it is). A temple, stoa or pyramid drawn in 3D
  parts takes only its height from them; anything else drawn that way (the Colosseum) is still built from its parts.
  Up to six digs are laid out where a site has room: a trench under a string grid, a spoil heap to ride, finds,
  and people at work. No spray spots go on ruins. Same on every quality setting.
- **Everything else on the map** (`src/geo/features.ts` sorts it; `src/world/venues/feats.ts` builds it):
  - *Snow* (`snow.ts`): three or more downhill runs in the square make it winter there. Runs have poles in the
    colour of how hard they are, jumps, boxes, rails, slalom gates and skiers; snow parks get half pipes. Chairs,
    cabins, drag lifts and moving carpets all run, and can be ridden; so can their cables, uphill.
  - *Ports and industry* (`port.ts`): container stacks with a way up each, sides to ride and here and there
    a tunnel through (nothing between them to fall into), quay and gantry cranes, carriers, storage
    tanks with a stair round them, silos, pipelines, conveyors that carry you.
  - *Castles* (`castle.ts`): city walls that aren't in ruins are whole, with battlements and a walk along the top;
    gates, forts, cannons.
  - *Race and kart tracks* (`race.ts`): the longest circuit that joins up (or the longest stretch, if the square cuts
    it off), kerbs, banks outside the tight bends, grandstands, and a field of cars.
  - *Quarries* (`quarry.ts`): a slope becomes square benches, flat ground a stepped pit. Dump trucks.
  - *Power* (`power.ts`): pylons and poles with wires to grind, wind turbines, solar rows as ramps, substations.
  - *Zoos* (`zoo.ts`): an enclosure for each animal mapped, with that animal in it (`sim/fauna.ts`); a zoo with
    few of them mapped gets some made up.
  - *Golf* (`golf.ts`), *beaches* (`shore.ts`, with waves to ride; `src/world/beach.ts` lays the sand as a gentle
    slope down to a smooth waterline, and `surf.ts` runs the wash up and down it), *locks, geysers and hot springs* (`waters.ts`:
    a geyser throws you as high as it goes, up to 24 m).
  - What goes round by itself is in `fleet.ts`: one instanced mesh a kind, tops you can stand on, belts, geysers.
    It's all the same on every quality setting.
- **Playgrounds** (`src/geo/playgrounds.ts`, `src/world/playground.ts`): equipment in every
  `leisure=playground`, outline or point. What's mapped (`playground=swing`, `slide`, `structure`…)
  stands where it's mapped; where little or nothing is, the place gets a set to suit its size:
  towers with slides and rope bridges, swings, basket swings, climbing domes and nets, seesaws,
  spring riders, roundabouts, sandpits, zip wires, playhouses, balance beams, monkey bars and
  trampolines, on soft ground, clear of walks, walls and steep ground. By day children ride what
  moves. All of it skates: slides are ramps, bars and edges grind, a net's ropes carry you to the
  top and trampolines bounce.
- **Roller coasters** (`src/world/coasters.ts`): the map has the real route from above, in dozens of
  short pieces, but not its height, only which piece passes over which (`layer=`). The pieces are
  joined into circuits and the heights made up to fit: a lift hill, falling hills, at least 4.6 m
  between track that crosses, clear of roofs and streets, level through the station, nothing steeper
  than about 50 degrees, banked into the turns. Both rails can be ground, uphill too (a full lap is
  over a kilometre at Cedar Point), and spring pads beside the low stretches lob you on. Trains run
  the circuits at speeds worked out from the drop; they stop at the station and hold back while
  you're on the track ahead. Track inside a building isn't drawn; under an open-sided roof it is,
  and a mapped tunnel with only sky over it gets hoops. A few metres missing between two ends that
  point at each other are filled in, sidings meet the main line at its height, and track that stops
  in the open comes down to a buffer.
- **Rides** (`src/world/rides.ts`): big wheels, carousels, drop towers, chair swings, pirate ships,
  pendulums, spinning cups, little planes, dodgems, water slides and log flumes (their lips grind).
- **Buildings** in a park get their own painted walls (picture-book fronts, striped big tops, show
  halls with painted bands, rockwork), modest heights and bright roofs; coaster stations are open
  canopies. Hotels, car parks and homes keep their ordinary look.
- **Dressing** (`src/world/parklife.ts`): a gate with the park's name where its main walks come in,
  stalls, balloons, strings of flags, queue rails, and after dark coloured bulbs, pools of light and
  floodlit rides. Walls and fences get an opening where a walk goes through.

Everything is painted into shared vertex-coloured meshes (`src/world/paint.ts`), one per block of
ground, so on phone settings Universal Orlando's two parks add about 25 draw calls and 6 to 10% more
triangles, and moving the rides takes well under 0.1 ms a frame. Thin track would be all ink line
from afar, so it's marked in the picture's alpha and the line pass lets go of it sooner. A square
with no park in it is built exactly as before. The backup tile map has no tracks or rides, only the
grounds, so there a park gets its painted buildings, gates and stalls.

### The look

One set of rules (`src/render/style.ts`), after the street-cartoon games of the turn of the century:

- **One ink.** Every outline, in the world, on people and in painted walls and signs, is `INK`. Ink is only
  for lines: black things (boots, tyres, speakers) are painted `COAL`, a dark indigo the lines show on.
- **Flat paint.** Colour, and a darker flat shape with a hard edge for shade, dirt or pattern. A gradient is a
  few hard steps (`stepped`), a cloud of spray one flat blot (`blot`), lamplight two flat discs. The ground's
  close-up patterns are cut to flat tones in the shader, so an edge is as clean underfoot as across the street.
- **Cool, clear shade.** Two tones and a middle one, the shade a cooler, darker version of the colour. People and
  animals get a lighter shade than the street, so they stand out in the sun or not.
- **Strong colour.** The final grade lifts colours that are nearly there and leaves greys alone; passers-by wear
  plain bright blocks.
- **No lens.** No light round the edges of things, no vignette, no haze from the sun. Lines get lighter with
  distance and are gone by the horizon.

### The words

What the game says should sound like a game: an arcade cabinet, not an essay. American spelling throughout.

- **HUD, prompts, map, menus:** two to five words, the verb first. No jokes, no asides. `NEED 2 MORE SKATERS`, `HOLD F · RELEASE ON THE DOT`.
- **When something's wrong:** what happened, then what to do about it. `LINK BLOCKED · CLICK IT INSTEAD`.
- **Characters:** one short line with an attitude. Each crew has its own (`LINES` in `src/game/recruits.ts`): Soda Riot
  shouts, Night Bus is half asleep, Static Heads talk in radio. A new crew needs a line of each kind.
- **Field guide:** a collectible card. Under eight words, and still a clue to where or what it is.
- Separate two bits of a line with ` · `, never a semicolon or a dash.

### Performance

Settings > GRAPHICS > FPS COUNTER (off at first) puts the frame rate on the HUD, small, under the
place's name, with a sparkline of the last few seconds (`src/ui/fpsmeter.ts`).

PERFORMANCE LOG, under it (off at first), writes down a row a second while you skate: the frame rate, how long
each part of a frame took here and (where the browser lets it be read) on the GPU, what was drawn, where you
were and what was going on; and a line for every frame that stuck, with what took longest. In Chrome and Edge,
on Android too, switching it on asks where to put the file, and it's added to twice a minute and whenever you
pause or look away, a line to an entry. The next time you play it goes on with the same file; the browser may
want a yes to that, asked for at the first tap. Elsewhere, or with the file out of reach, the last hour and
a half is in a store of its own on the device and EXPORT LOG hands over a text file (`src/core/perflog.ts`).
Either way it goes nowhere else. `node tools/readlog.mjs log.txt` says what's in one: what goes with the slow
seconds, the slowest places, and the frames that stuck. Each row also times the same small sum, so a phone
that's slow for reasons of its own can be told from a game that's asking too much.

Profiled with a dense square (République, Paris) in software GL, where the cost of each part is easy
to see; the frame went from about 426 ms to 234 ms there, and the simulation from 1.5 to 0.8 ms:

- **Draw what's near** (`src/render/nearinst.ts`): trees, grass, reeds, bushes, streetlights and all
  the street clutter are instanced across the whole square, so they were never frustum culled and
  every one of them cost vertex work every frame. Now only those within a radius of the player
  (450 m for trees, 220 m for lamps, 130 m for clutter, 70 m for grass) are packed into the drawn
  buffer, repacked every few metres. People more than 120 m off or behind the camera aren't drawn
  (they still walk about). Together that took the frame from 2.8 M triangles to 0.9 M.
- **Draw only what's in the picture** (`src/render/view.ts`): three.js culls an instanced mesh whole
  or not at all, so people, cars, animals, trees and clutter are now each tested against the view
  before being packed. Launch pads and the blank wall frames became a handful of instanced meshes,
  and people more than 30 m off use bodies with a fifth of the triangles. Times Square went from
  746 draw calls and 1.35 M triangles to 461 and 0.77 M, Amsterdam from 983 and 1.70 M to 449 and
  1.12 M.
- **Nearest first**: three.js sorts solid things by material before distance, so a street behind the
  building in front of you was often shaded and then painted over. They're drawn nearest first
  instead, in bands that double with the distance, and by material within a band (which halves the
  shader changes, for the same picture), with the sky last. FXAA looks at its corner texels only where the first four
  show an edge, and the lit-window map is only read once the windows glow. With the culling, a
  software-rendered frame went from about 227 to 167 ms in Times Square and from 152 to 90 ms in
  San Francisco.
- **Walls nearest first** (`src/render/nearorder.ts`): the walls are the dearest pixels in the game
  (every window casts a ray into a room), so a chunk of the city has one indexed wall mesh whose
  triangles are kept in order round the camera, and hidden walls are mostly never shaded. The order
  is a counting sort of the index into 256 rings, redone once the camera has moved 8 m or a tenth of
  the way there, a few thousand triangles a frame. Wall pixels shaded per wall pixel seen went from
  1.76 to 1.15 in Times Square and from 1.54 to 1.31 in San Francisco, with 83 building meshes in
  view instead of 152 and a third fewer vertices.
- **Figures in a few draws** (`src/render/rig.ts`): a skater is a tree of thirty-odd rigid pieces, each
  with an ink hull. Everything drawn the same way is gathered into one skinned mesh whose bones are
  the pieces themselves, so posing, hiding and measuring them works as before.
- **Street furniture baked per patch** (`src/world/batcher.ts`): plain colours become vertex colours,
  so a patch's benches, rails and signs are one mesh and one ink mesh whatever their paint. Ink
  thickness is per vertex, and the ink isn't drawn past 140 m, where the post pass's edges do the job.
- **Roof detail only while it covers a pixel** (`src/render/size.ts`, `nearorder.ts`): three quarters of
  a dense city's building triangles are lips, vents, rails and tanks, most of them too far off to see.
  Each triangle knows how big the thing it belongs to is (joined up by shared corners; an edging or a
  rail is as wide as its strip, a tank as wide as itself, a mast counts for its height because the ink
  draws it). The nearest-first sort puts whatever is under a pixel at the end of the index and the draw
  range stops short of it, so there's no extra draw. Buildings went from 814k triangles to about 410k
  kept in Times Square; on phone settings the whole frame went from 328k to 227k there and from 477k
  to 322k in Paris, 16% and 20% less time in software GL.
- **Ground in blocks** (`terrainMeshes` in `src/world/ground.ts`): where the ground is flat to about a
  centimetre, up to 16 x 16 cells are one fan from the middle to every point round the rim, so
  neighbours always meet corner for corner. Chunks past 170 m use a coarser index (14 cm) over the
  same vertices. The ground went from 358k triangles to 178k near and fewer again far off.
- **Hidden things stay put** (`placeVisible` in `src/render/freeze.ts`): matrices are worked out only
  for what's visible; two objects in three aren't at any moment. The minimap's markers are drawn
  once each and stamped.
- Together, on phone settings (software GL, average of 12 views): Times Square from 348 draws and
  395k triangles to 261 and 329k, Alexanderplatz from 416 and 429k to 279 and 388k, with the script
  time to submit a frame down 14% and 22%.
- **Ground shader**: the detail textures (asphalt grain, grass, paving, rock, snow) are only sampled
  where that kind of ground is and within the distance it shows; the terrain went from 127 ms to
  65 ms of the frame.
- **Building variety at the same draw calls**: every design of every facade family is a layer of one
  texture array (512 px; the lit-window map and glass mask are half that), and each wall vertex
  carries its layer, so all of a chunk's walls are one mesh with one material, whatever they're
  dressed as. Walls are built saying which design they want as 256 × k on their v, which `weld`
  (`src/render/soup.ts`) turns into the layer. Rooftop pieces are merged into the chunk's wall and roof meshes. Measured
  over five cities (Times Square, Paris, Shibuya, Amsterdam, Mong Kok): distinct building looks
  (family, design, roof, wall pieces) went from 16–24 to 139–175 and the effective number (exp of
  the entropy) from about 3 to 30–52, with the same building meshes, 5–8% more triangles in view
  and a software-rendered frame 3–15% slower (most of it the richer rooms).
- **Rooms behind the windows** cost about 6% of a frame in a dense city: the shader only runs on
  glass pixels and fades out past 180–260 m, so fewer windows wouldn't buy much. `?rooms=0` turns
  them off.
- **No freeze as play starts**: the picture effects' shaders are compiled on the loading screen too,
  and the scene is drawn once out of sight before it goes. The loading screen then waits on a fence
  until the GPU has really finished that drawing: some drivers only compile a shader fully when it's
  first drawn with, and the wall shader, with every interior in it, is a big one (in software GL
  it's 9 s, which used to land in the first seconds of play). The near-ground atlas starts empty on the GPU and builds its
  mipmaps once rather than after each of its nine tiles, and the globe behind the loading screen is
  redrawn only when it moves: about a second off the load.
- **Painting while the map downloads**: the facades and shop fronts depend on where a place is, not on
  what's mapped there, so `paintAhead` paints them during the download and the build only paints
  what the map added (a landmark's stone, a wall finish). Everything that loads shares one clock
  (`src/core/breathe.ts`), so no stage waits for a frame that another has just let through, and
  looking up which building a shop is in, or a wall stands behind, goes through a grid. Up to the
  street stages, not counting the download, Times Square's load went from 3.45 to 3.0 s in software GL
  and Amsterdam's from 5.0 to 3.9 s.
- **Loading without freezes**: the build gives the loading screen a frame every ~25 ms wherever it
  can (between buildings, between stages, between crews of skaters, between near-ground tiles).
  Shaders are compiled for the target the game actually draws into (the post-processing buffer:
  programs compiled for the screen are different programs, and used to be compiled all over again
  in the first frame), a branch of the scene at a time; each program then finishes linking, and
  every texture (including those only a patched shader binds) is uploaded, a few per frame before
  the curtain lifts. Billboard placement tests parks and plazas by bounding box first. Times
  Square, software GL: the longest freeze while building went from 668 ms to about 300 ms, and
  billboards from 400 to 75 ms. `?prof` prints the stage times; `prof.ends` has when each ended.
  Long builders (the map, the terrain, water, road grades, decks, props, venues, rooms, signs, lanes,
  spray spots) are generators run by `steps` (`src/core/breathe.ts`), which draws a frame whenever
  one is due. Over six cities in software GL the time the page was blocked (long tasks, past their
  first 50 ms) went from 31.6 s to 17.6 s, tasks over 100 ms from 142 to 89, and the city came out
  the same to the last triangle. What's left is mostly texture uploads and shader compiles. With
  MEMORY SAVER on, the city goes to the GPU a few MB at a time (`uploadAll` in `src/render/cull.ts`).

On phones (touch screens default to LOW quality; measured as an iPhone 13 in landscape, Times
Square, software GL):

- **Adaptive resolution** (`src/render/dynres.ts`): the drawing buffer follows the frame rate.
  Below ~48 fps the pixel ratio drops (aiming at 18 ms, at most 20% a step, down to 60% of the
  base); after a few seconds of full frame rate it creeps back up, to 1.5 where the screen is dense
  enough to show it. If a drop doesn't speed things up (the CPU is the limit) the pixels go back and
  it waits, twice as long each time, before trying again. A size that turned out too much is
  remembered (30 s, then twice as long each time), so it doesn't climb into the same wall over and
  over. Off in headless test runs unless `?dynres=1`. Frames that are long because this thread was
  busy don't count against the pixels, nor do a few that stuck: the middle half of each second's
  are what it goes by. On phones the canvas itself never changes size (`src/render/roomy.ts`): that has
  the page wait for every frame it's sent, up to a quarter of a second in a log from a real one. The
  picture goes in the corner of it, and the corner's stretched over the screen.
- **Even pacing** (also `dynres.ts`, on any screen): a device that's well short of the screen's rate
  and can't get there with fewer pixels draws on every second (third...) refresh instead, because 42
  frames a second on a 60 Hz screen come out uneven and look worse than a steady 30. It tries the
  faster rate again now and then. Touch devices stop at 60 on faster screens, to stay cool. The time
  step is snapped to the screen's refresh, as browsers' clocks waver by a millisecond or so.
- **Lighter post pipeline**: 8-bit targets (the scene stored as sRGB, so darks don't band) instead
  of half float, and no FXAA pass; a phone's dense screen hides the jaggies. Dropping FXAA alone
  took the software frame from 182 to 138 ms; the 8-bit targets halve each pass's memory traffic on
  a phone's tiled GPU (software GL can't show that).
- **Static things stay put** (`src/render/freeze.ts`): the city's few thousand meshes no longer
  rebuild their matrices every frame, only the pads' arrows and the turning beacons.
- **Upload what's drawn** (`src/render/instdirty.ts`): crowd and traffic instance buffers send only
  the instances in use, not the whole buffer sized for the busiest moment.
- **Less 2D work**: the minimap redraws at 30 Hz, and the HUD only touches the score and boost bar
  when they change. People are drawn out to 90 m rather than 120.
- **Canvas memory**: the painted ground and the shop-sign masks free their source canvases once
  they're on the GPU (16 MB each at 2048 px); mobile Safari caps what all canvases may hold.

- **No sudden work.** The sharp ground tiles are painted, and sent with their mip levels, a strip a
  frame (a tile used to be one 5.6 MB upload on HIGH and a rebuild of the whole atlas's mips). With the worker
  painting them, skating over tile after tile takes this thread 36 ms in all, where it took 679. What
  hasn't been seen yet goes to the GPU while loading (`sendRest` in `src/render/cull.ts`), not in the
  frame it comes into view. When a frame is long only the skater is stepped twice, not the world.
- **Less garbage** (a collection is a hitch): the minimap keeps a short list of what's near, sorts
  return whole numbers, and `src/render/settle.ts` gives instanced and skinned meshes their own copy
  of a shared material, so three.js needn't look its shader up again at every draw. About half as
  much is allocated per frame.
- **Counted in a phone chip's cycles.** ARM's Mali Offline Compiler says what a shader costs on the chips
  phones have; multiplied by the pixels each one shades, a frame of Times Square went from 52 to 30
  cycles a pixel, rooms and all, for the same picture. The walls' shader was so big it kept registers
  in memory: now there's one for each kind of wall (`RoomKind` in `src/render/rooms.ts`), at half precision
  inside the rooms. The gathered walls draw their depth first, so nothing hidden is painted. The last
  pass (`src/render/post.ts`) is compiled with only what's in use: 21.6 cycles to 2.7.
- **A function a person, a function a car.** With the whole of a walker's or a driver's moment written
  out inside one loop, the browser kept starting over on compiling it and never got to the end.
  `Crowd.live` and `figure` and `Traffic.drive` are called once each instead. Numbers that would be
  handed to small functions thousands of times a second go through a shared array (`J`, `AHEAD`):
  each one passed is a bit of garbage. Graffiti keeps a short list of the walls and cans round you.
- **Hitches found with fixed dice.** Seed `Math.random`, step the same square twice, and a slow step
  that comes at the same number both times is work, not luck. That's how the walled-in check
  (`src/game/trapcheck.ts`, 9,216 readings of the ground at once, now spread over a dozen steps),
  junction conflicts (`Traffic.ready`, a turn a step) and wall painters (dressed as the square
  loads) were found. Steps over 2 ms in 6,000: Times Square 43 to 0, Shibuya 33 to 2, Paris 50 to 10.

Together the software-GL frame went from about 182 to 164 ms and the script time per frame from
6.9 to 5.9 ms; on a real phone most of the gain is in fill rate, which software GL doesn't model.

**Distance and memory settings** (pause menu › Settings; measured as a Pixel 7, Times Square). A
profile showed the simulation at 1–2 ms a frame: the cost was drawing (401 draw calls and 708 k
triangles a frame) and memory (a 462 MB heap after garbage collection).

- **VIEW DISTANCE** (NEAR 450 m / MEDIUM 750 m / FAR, the whole square; phones default to MEDIUM):
  the fog closes in to match, and building, terrain, deck and tower chunks wholly past it aren't
  drawn (`src/render/cull.ts`, by layer, so it never fights code that shows and hides its own
  things). It applies at once.
- **DETAIL DISTANCE** (NEAR 150 m / MEDIUM 280 m / FAR 500 m / ALL; phones MEDIUM, desktops ALL):
  balconies, bays and rooftop clutter go into meshes of their own per building chunk (a mansard,
  tiers or a crown stay with the walls, since they're the building's outline), and the skate kit,
  props, scaffolds and street works merge per material per chunk-sized square instead of across
  the whole map. Past the distance they aren't drawn. With ALL they merge as before (fewer draw
  calls when everything is drawn anyway), so switching away from ALL takes effect from the next
  square. Phone defaults: 317 draw calls and 498 k triangles a frame (from 401 and 708 k); NEAR
  and NEAR: 233 and 432 k.
- **A leak fixed**: the buildings' JS vertex arrays (plain number arrays, twice the size of the
  typed copies) were kept alive by closures over the build's scope. They're emptied once each mesh
  is made: the heap after a load went from 462 to 239 MB for everyone.
- **Leaving a square let go of nothing**: the sun and sky lights were kept between squares, and a
  light knows its scene, which three.js's render lists tie to every material, mesh and shader
  closure in it: the whole old city stayed alive on the globe and through the next load (two
  cities in memory at the peak). They're dropped on teardown now; a heap snapshot on the globe went
  from 190 to 51 MB. The buildings' window-glass masks, which only the shader patch knew about,
  weren't freed with their materials either (9 GPU textures a square in Paris); a material now
  lists such textures for disposal. Checked by loading, leaving and reloading a square four times
  (GPU textures on the globe stay at 12, geometries at 7) and with two minutes of play (flat).
  Later the HUD came to hold the last square's paint, and through it the city: `HUD.forget()` drops
  that and the map (The Loop, back on the globe: 268 to 66 MB).
- **Ground paint on airfields and farms**: slab joints and crop rows are cut to their outline by hand
  instead of with a canvas clip (JFK's ground: 803 to 226 ms, the same picture).
- **Falling in the water** looks for the shore outwards from where you fell, over a map of dry land made
  at load: 60 ms hitches to under 1.
- **When the browser takes the graphics away** (`src/core/gpu.ts`): a phone short of graphics memory
  drops the page's WebGL context, and everything but the HUD goes white. The game stops and offers
  to reload the same square; if the graphics went while they were in use (not while the page was in
  the background), PERFORMANCE MODE comes on in the settings (smaller textures, nearer view and detail
  distances, no cast shadows), and if that wasn't enough WINDOW INTERIORS goes off. The globe's texture
  is 4096 px wide on phones and tablets, 8192 px elsewhere, and is off the GPU while you skate
  (or packed, a quarter of the size, where there's packing).
  `?safe=0|1` and `?windows=0|1` pick for a test.
- **Textures packed by the phone itself** (`src/render/squeeze.ts`): everything here is painted as the
  square loads, so there are no packed textures to download. A shader works out the 16 bytes of each
  4 x 4 ASTC block (two colours and sixteen steps between them, which suits flat paint with ink round
  it); they go from the picture it draws to a buffer to the packed texture without passing through
  the page, and a sample is checked against the original before that's let go of. Mark a texture
  `still()` if it's painted once and never again. Phones and tablets only (`?squeeze=1` elsewhere).
  Normals and colours are packed too (`slim` in `src/render/cull.ts`). Times Square on a phone: 431 to
  274 MB of graphics memory, 475 to 318 at the peak of loading, and the rooms behind the windows are
  11 of those.
- **The city in a few draws** (`src/render/gather.ts`, with MEMORY SAVER; `?gather=0|1`): issuing 400
  draws was most of a phone's main thread. Chunks in the same material share one set of buffers, and
  those in the picture go out nearest first in one multi-draw. A piece's own mesh stays, on no layer,
  to say if it's shown, which triangles it has, and to throw its shadow. Draws went from 401 to 210
  and the time to issue them from 13 to 9 ms (Times Square, this machine slowed four times). Once the
  square's loaded those meshes leave the scene (`untree`), batches with nothing in the picture aren't
  set up at all, and since the walls' depth is down first the rest is drawn a shader at a time
  (`ORDER` in `src/render/view.ts`): three.js goes through 582 things a frame, not 1,533, and the time
  fell another fifth. (Doing the same for people, cars and clutter, a kind at a time out of shared
  buffers, was tried: no quicker.)
- **A wood is mostly trees you can't see.** Athens had places that drew twice what the rest of the square did,
  all of it leaves: a hill of 6,500 trees at 120 triangles and up. Trees come in three shapes by distance, the
  plainest 20 triangles, and where they're thick only the nearest few hundred get the finer two
  (`most` in `src/render/nearinst.ts`, counted all round, so nothing changes as you turn). Gathered pieces are
  cut into squares of a street or so, each tested against the picture and with its biggest things first in the
  index, so what's too small to see is left out by stopping short. Nothing's put in order as you go any more,
  which had meant sending the GPU the roofs' index again each time. The ground has five levels of detail, not
  two. Athens at MEDIUM: 510k triangles in the middling place and 1,087k in the worst, now 369k and 599k.
- **Behind the houses, over the hill** (`src/render/horizon.ts`, where the city's gathered; `?horizon=0|1`): each
  time the camera's gone a metre or so, a skyline's worked out round it: for each of 180 ways and 37 distances,
  how steeply up what's nearer goes, from the ground's shape and the plain solid buildings (`opaque` in
  `src/world/buildings.ts`: no rooms inside, nothing on legs). Pieces and squares of the city that don't come up
  over it aren't drawn. All of it errs towards drawing. The nine views in Athens with most in them, at FAR: 507k
  triangles to 257k on average. `tools/perf/horizon.cjs` draws the same frames of play with and without it and
  compares them.
- **Walls go down twice only where it pays**: the depth of the nearest 120 m of them goes first, so what's behind
  isn't painted. Further off there's little picture behind each, and from a hill that was 140k triangles more.
- **Fewer things to clear up after**: now and then the browser goes through every object there is, and on a phone
  that's half a second of stumbling. A number kept in an object can be an object too. The boxes, walls and rails
  to bump into and grind keep theirs in rows (`Row` in `src/world/collision.ts`), and the grids' empty cells share
  one list. Going through the lot: 189 ms to 138, on the machine these were measured on (`tools/perf/gc.cjs`).
- **Loading in less room**: a phone that runs short of memory as a square loads is slow for a minute after, with
  everything taking several times as long. Big arrays are handed back the moment they're done with rather than
  when the collector gets round to it (`freeNow` in `src/core/free.ts`), and with MEMORY SAVER the city's shapes
  and textures go to the GPU as soon as it's built, before the crowd, the traffic and the graffiti are made.
  Athens: 1,112 MB for the page at most, now 892, and from 982 to 600 in the last stretch before play.
- **Room for who's there**: the crowd's buffers start with room for 48 of each part and grow
  (`fits` in `src/sim/crowd.ts`); room for everybody in town under every kind of hat was 13 MB, twice.
  The canvases things were painted on are let go of with MEMORY SAVER.
- **MEMORY SAVER** (phones default ON): once the city is built it's drawn once, whole, into a 1×1
  target, so every mesh is on the GPU and three.js lets go of its JS copy of the vertex arrays
  (135 MB down to 12 MB); this also compiles every shader before the curtain goes up, rather than
  hitching when something first comes into view. Meshes let go of can't be raycast, so the
  "what's this?" pick also marches the collision world (ground, roofs, decks).

## Music review page

`critics.html` (deployed alongside the game) plays every Walkman tune next to a
proposed revision, with the verbatim reports from three critic agents (a
Naganuma fan, a music theorist, a pop-funk and hip-hop fan) and a summary of
the changes. Every change has a checkbox, and you can write notes on each tune.
Notes export as JSON (`celplanet-music-review/2`; `/1` files still import) and
stay in the browser's localStorage; they are never part of the repo. Each tune's
card gathers the reviewer's notes, each critic's comments and the changes in one
place. Changes are tagged by round: round 2 adds tape-wide rules (fewer stutters,
breaks that keep the band, tempo, each tune's own voices and drum kit, loop
length) and withdraws round-1 changes listed in `DROPPED`. `replacements.ts`
holds five proposed replacement tunes, playable as "NEW". Every panel, side, tune and
sub-section folds (all start closed), and a contents list jumps to any tune. The revisions live only in
`src/review/` (`revise.ts`, `replacements.ts`, plus `extra.ts` for review-only
voices); the game's tape is unchanged until a review is approved.

## Data sources and attribution

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), via the
  public [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) instances (several are
  tried in turn).
- Buildings OpenStreetMap doesn't have: footprints traced from aerial photos (Microsoft's, Google's and
  others) from the [Overture Maps Foundation](https://docs.overturemaps.org/attribution) (ODbL), read
  a few kilobytes at a time from its public tile file. The quick
  map comes from the same files: OpenStreetMap's data, and business names from Meta, Microsoft and others
  (CDLA-Permissive-2.0).
- Runways: [OurAirports](https://ourairports.com/data/) (public domain).
- Place search and names: [Nominatim](https://nominatim.org/) (one request per search / pin drop).
- Detail map: OpenStreetMap standard tiles. These public services have usage policies meant for
  light, interactive use; for a busy deployment, point `src/geo/overpass.ts`, the Nominatim calls in
  `src/main.ts` and the tile URL in `src/ui/globe.ts` at your own or a commercial provider.
- Elevation: [Terrarium tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data
  (sources include SRTM, GMTED, ETOPO1, NED and others; see the registry page for full credits).
- Globe: [Natural Earth](https://www.naturalearthdata.com/) land and country outlines (public
  domain), the 1:10m set simplified into `public/globe/earth.json` by `tools/build_globe.py` and drawn into an
  8192 x 4096 texture (4096 x 2048 on GPUs or devices that cannot hold it).
- Fonts via [Fontsource](https://fontsource.org/): Bungee, Bungee Shade, Rubik Mono One, Rubik Wet
  Paint, Sedgwick Ave Display, Bangers, Londrina Solid and Monoton (SIL Open Font License);
  Permanent Marker and Rock Salt (Apache License 2.0).
- Audio samples: CC0 recordings, see `public/samples/CREDITS.md`. All music is original.

## Layout

```
src/cloud/    optional sign-in: what's kept, the two-device merge, Firebase, carrying http saves to https
src/geo/      Overpass fetch + cache + bundled presets, OSM parsing, projection, elevation, geometry helpers
src/world/    collision world, ground painter, buildings, courtyard gates and stadium bowls, amusement parks, bridges, props, skate kit, city builder
src/sim/      density estimate, traffic, crowds, vehicle and people meshes
src/game/     skater, chase camera, crew, play session
src/audio/    synth engine, sequencer, Walkman tape, the townsfolk's voices
src/ui/       globe picker + detail map, HUD + minimap, Walkman deck, touch controls
src/render/   toon materials, post-processing, sky, effects (from the original engine)
tools/        fetch_presets.ts: bundles the menu presets' map data into public/presets;
              preset_maps.mjs: the monthly refresh of them, kept in releases rather than git
```

## Known limitations

- Overpass servers can be slow or busy; the loader retries other servers, and fetched squares are
  cached for the next visit. The bundled preset maps are a snapshot from when they were fetched. Very dense squares (central Tokyo, Manhattan) take longer to build.
- Building interiors are skipped apart from the rooms you can skate into (see Rooms inside), and so are tunnels and underground roads. Untagged building heights are
  estimates.
- On narrow streets shared with trams, cars coming the other way can brush the side of one.
