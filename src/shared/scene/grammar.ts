import { ICON_GROUPS } from './iconSet'

const ICON_LIST = ICON_GROUPS.map((g) => `${g.name}: ${g.icons.join(' ')}`).join('\n     ')

/** A well-built 3D model, shown to the drawer as the quality bar (also rendered in the dev sketch page). */
export const CAR_EXAMPLE = `shape body "-2.3,0.35 2.3,0.35 2.42,0.72 2.15,1.02 0.95,1.16 -2.05,1.18 -2.42,1.02" 1.9 0 0 0 color=red r=0.1
shape cabin "0.95,1.15 0.32,1.7 -1.32,1.72 -2,1.15" 1.7 0 0 0 mat=glass
shape roof "0.36,1.68 -1.34,1.7 -1.32,1.8 0.3,1.78" 1.76 0 0 0 color=red r=0.03
part fl wheel 0.9 0.38 0 1.45 0.45 0.88
part fr wheel 0.9 0.38 0 1.45 0.45 -0.88
part rl wheel 0.9 0.38 0 -1.5 0.45 0.88
part rr wheel 0.9 0.38 0 -1.5 0.45 -0.88
part hl1 rounded 0.08 0.16 0.38 2.38 0.85 0.62 mat=glow r=0.04
part hl2 rounded 0.08 0.16 0.38 2.38 0.85 -0.62 mat=glow r=0.04
part tl1 rounded 0.06 0.14 0.3 -2.4 0.95 0.66 color=#c4161c mat=glow r=0.03
part tl2 rounded 0.06 0.14 0.3 -2.4 0.95 -0.66 color=#c4161c mat=glow r=0.03
part grille rounded 0.06 0.2 0.9 2.4 0.55 0 color=#333 r=0.04
part bumperF rounded 0.18 0.16 1.9 2.38 0.36 0 color=#2b2b2e mat=rubber r=0.06
part bumperR rounded 0.18 0.16 1.9 -2.42 0.38 0 color=#2b2b2e mat=rubber r=0.06
part mirrorL rounded 0.14 0.12 0.18 0.75 1.2 1.02 color=red r=0.04
part mirrorR rounded 0.14 0.12 0.18 0.75 1.2 -1.02 color=red r=0.04
label body "Body" side=top
label fl "Wheel" side=bottom
label cabin "Windows" side=left
anim fl spin axis=z
anim fr spin axis=z
anim rl spin axis=z
anim rr spin axis=z`

/** A complete figure in the scene language: the quality bar shown to the drawer (also the dev sketch page's demo). */
export const FIGURE_EXAMPLE = `part base plate 6.4 0.3 3.8 0 0 0
part scale ruler 4.8 0.03 0.32 on=base at=top 0.2 0 1.45
part stand rounded 1.2 0.7 1.2 on=base at=top -2.1 0 0 r=0.12
part lock knob 0.3 0.14 on=stand at=top 0.3 0 0.3
part post cylinder 0.16 2.7 on=stand at=top mat=metal
part cap sphere 0.22 on=post at=top
part clamp rounded 0.42 0.36 0.42 on=post at=center 0 0.75 0 r=0.06
part thumb knob 0.16 0.2 on=clamp at=back rot=1.5708,0,0
part arm cylinder 0.11 2.75 on=clamp at=right rot=0,0,1.5708 mat=metal
part gauge dial 0.95 0.24 on=arm at=right 0 -0.12 0
part stem cylinder 0.07 1.05 on=gauge at=bottom mat=metal
part tip sphere 0.12 on=stem at=bottom color=accent
part rail rounded 3 0.08 0.2 on=base at=top 1.3 0 -0.7 r=0.03 mirror=z
part carriage rounded 1.5 0.12 1.1 on=base at=top 1.8 0.08 0 r=0.04
part pull knob 0.18 0.22 on=carriage at=right rot=0,0,1.5708
part blockA rounded 0.42 0.8 0.7 on=carriage at=top -0.45 0 0 r=0.04
part blockB rounded 0.42 0.56 0.7 on=carriage at=top 0 0 0 r=0.04
part blockC rounded 0.42 0.34 0.7 on=carriage at=top 0.45 0 0 r=0.04
label gauge "Dial gauge" side=right
label stem "Plunger" side=right
label carriage "Sliding carriage" side=right
label post "Stand" side=left
act carriage slide axis=x by=-0.9
act stem slide axis=y by=-0.46
act gauge needle by=250
control slider "SLIDE THE CARRIAGE"
readout "reads {8.0..3.4} mm"
tweak raise slider "Raise the arm" 0 0.6 0
act clamp slide axis=y by=0.6 with=raise
explode`

const CAR_SHORT = `shape body "-2.3,0.35 2.3,0.35 2.42,0.72 2.15,1.02 0.95,1.16 -2.05,1.18 -2.42,1.02" 1.9 0 0 0 r=0.1 color=accent
shape cabin "0.95,1.15 0.32,1.7 -1.32,1.72 -2,1.15" 1.7 0 0 0 mat=glass
part fl wheel 0.9 0.38 1.45 0.45 0.88 mirror=z
part rl wheel 0.9 0.38 -1.5 0.45 0.88 mirror=z
part lamp rounded 0.08 0.16 0.38 2.38 0.85 0.62 mat=glow r=0.04 mirror=z
anim fl spin axis=z
anim rl spin axis=z`

function indent(text: string): string {
  return text.split('\n').map((l) => '    ' + l).join('\n')
}

/** Reference sheet for the scene language, embedded in the drawer's system prompt. */
export const SKETCH_GRAMMAR_DOC = `SCENE LANGUAGE — one command per line, nothing else. No markdown, no prose.
Strings use double quotes; write \\n inside a string for a line break. Options are key=value. Bad lines are skipped.

FIRST LINE — decide if a picture helps at all:
  none                              (write ONLY this if a sketch would not help: greetings, yes/no, a single fact,
                                     a definition, a short instruction, opinions, chit-chat, or when the user just
                                     wants something done on their PC)
Otherwise start with:
  title "Short topic"               (2-4 words)
  mode 2d | mode 3d                 (3d for physical objects/machines/anatomy/space or when asked for 3D; 2d for flows,
                                     systems, concepts, comparisons, and for drawings/illustrations of things)
  focus X Y W H                     (screen region the question is about, 0-1000 normalized; omit if not about the screen)

2D — coordinates are free (think of a ~100 x 75 canvas); Margin auto-sizes boxes to their text, separates overlaps,
routes arrows around boxes, places labels, and fits the window to the drawing. Just give a sensible rough layout.
  node ID "Label" X Y [shape=S] [w=W] [h=H] [color=C] [fill=C]   (X Y = CENTER; fill = soft background tint)
     shapes: box rounded pill circle ellipse diamond hexagon triangle parallelogram cylinder(database/storage)
             cloud(internet/services) document(file/report) star(highlight) person(user/role) text(no outline)
  arrow FROM TO ["label"] [route=straight|curve|elbow] [curve=-1..1] [head=end|both|none] [dashed] [thick] [color=C]
     curve: arcs (great for cycles and feedback loops); elbow: right-angle connectors (org charts, pipelines).
  curve X1 Y1 CX CY X2 Y2 [arrow] [dashed] [color=C]           (free curved line bending toward CX CY)
  line X1 Y1 X2 Y2 [dashed] [color=C]
  group ID "Label" X Y W H [color=C]                           (dashed container around related nodes; X Y = top-left)
  path "M 0 0 C 10 20, 30 20, 40 0" [color=C] [fill=C]         (any free shape: waves, graphs, outlines; numbers only)
  text "short note" X Y [size=3..8] [color=C]
  ILLUSTRATION shapes — to DRAW an object, animal, place or scene (a car, a cell, a house, a planet), compose it
  from these (later lines draw on top), then add a few text labels beside the parts:
  circle X Y R | ellipse X Y RX RY | rect X Y W H [r=corner] | poly "x,y x,y x,y ..."
     options: [color=C] [fill=C] [hatch] [dashed]       (fill = solid color; hatch = hand-drawn shading instead)
  Example (a side-view car):
    poly "10,40 20,30 34,22 58,22 70,30 88,32 92,40 92,46 10,46" color=ink fill=red
    poly "36,25 56,25 64,31 30,31" fill=#bfe3f2
    circle 28 46 7 fill=#333
    circle 28 46 3 fill=#ccc
    circle 74 46 7 fill=#333
    circle 74 46 3 fill=#ccc
    rect 88 35 4 3 fill=yellow
    text "headlight" 98 30 size=3.5
  icon NAME X Y [size=S]           (hand-drawn icon; NAME from the library below, or any plain word: it maps by meaning)
     ${ICON_LIST}

READY-MADE EXPLAINER LAYOUTS: the clearest way to explain most topics. Write the header line, then its entries;
Margin places everything (no coordinates). Prefer one of these whenever the answer is parts, roles, steps, a
comparison, pros and cons, history, a loop, a central idea, a narrowing process, a 2x2, or key numbers.
ICON is optional on every entry (a library name). Keep labels 1-4 words, details under 8 words. 2-6 entries.
  list "Title"                     then: item ICON "Label" ["short detail"]        parts, roles, features, tips
  steps "Title"                    then: step ICON "Label" ["detail"]              a process in order (3-6 steps)
  compare "Left" "Right" [left=ICON] [right=ICON] [title="…"]   then: left "point"  right "point"   A vs B
  proscons "Title"                 then: pro "point"   con "point"                 trade-offs, should I…
  timeline "Title"                 then: event [ICON] "when" "what happened"       history, milestones, plans
  cycle "Title"                    then: stage ICON "Label"                        loops: water cycle, feedback
  hub ICON "Center idea"           then: spoke ICON "Label" ["detail"]             one idea and what it touches
  funnel "Title"                   then: level "Label" ["detail"]                  sales funnel, filtering stages
  quadrant "Title" "x axis" "y axis"   then: cell [ICON] "Label" ["detail"]  (top-left, top-right, bottom-left, bottom-right)
  stats "Title"                    then: stat ICON "42%" "what it measures"        key numbers
  Example:
    title "Developer advocate"
    mode 2d
    list "The job in 3 parts"
    item terminal "Teach developers" "docs, demos, workshops"
    item people "Build community" "events, forums, meetups"
    item megaphone "Represent developers" "bring their voice back"
  Tips: 4-12 nodes; labels 1-4 words; spread nodes out (15+ units apart); flows left→right or top→bottom;
  use different shapes for different kinds of things; curved arrows for loops; groups for layers/stages.

3D FIGURE: an isometric technical drawing of a real object, inked in live, part by part, on a card with a hint and a
live readout. y is up, x is to the right, z is toward the viewer. Keep the whole figure within about -5..5.
THE OBJECT IS THE EXPLANATION. Build the real thing (machine, instrument, tool, device, vehicle, organ, building) from
many small precise parts. For an abstract idea, invent a physical machine whose working IS the idea (a rate limiter
becomes a hopper with a gate; a cache becomes a cabinet of drawers). Never boxes with words on them.

PLACING PARTS. Give the first part (usually a base plate) a position; attach everything else with on=:
  part ID KIND SX SY SZ X Y Z [options]                    free position (X Y Z = its center)
  part ID KIND SX SY SZ on=OTHER [at=SIDE] [DX DY DZ] [options]
     Sits FLUSH on that face of OTHER, centered; Margin computes the exact position, so nothing floats or sinks.
     SIDE: top (default) bottom left right front back center inside.  left/right = -x/+x, front/back = +z/-z.
     These are OUTER faces (at=bottom hangs it underneath). at=inside stands it on OTHER's floor, within it.
     DX DY DZ (optional) slide it from the centered spot, e.g. "on=base at=top -1.5 0 0.4" = on the base, left and forward.
     An attached part moves with what it sits on. Chain them: base, column on base, arm on column, gauge on arm.
  Round kinds take SX=diameter SY=height only (two numbers).
PLAIN KINDS: box, rounded (r=corner radius), wedge (ramp, tall at -x), cylinder, cone, capsule, sphere (SX=diameter),
  hemisphere (dome), torus (SX=outer diameter SY=thickness), tube (hollow: SX=outer diameter SY=height SZ=inner diameter).
  Cylinder, cone, capsule and tube stand UPRIGHT; lay one down with rot=0,0,1.5708 (along x) or rot=1.5708,0,0 (along z).
DETAILED KINDS (use these generously: Margin draws their small features, which is what makes a figure look crafted):
  plate   SX SY SZ   base plate with a seam, a screw in each corner and feet      (start most machines on one)
  dial    D T        gauge facing the viewer: bezel, ticks, an accent needle       (act ID needle swings it)
  knob    D H        knurled knob with a pointer mark         button  D H   push button on a collar
  screw   D H        slotted screw head (use ring= or mirror= for several)
  gear    D T        toothed wheel facing the viewer [teeth=N]     wheel  D W   tire, rim and spokes, facing the viewer
  fan     D H        rotor with blades, axle up [blades=N]         spring D H   coil spring, upright [coils=N]
  ruler   SX SY SZ   graduated scale lying flat                    grille SX SY SZ  panel with vent slots (front face)
  screen  SX SY SZ   display with a dark glass face (front)        handle SX SY SZ  U-shaped grab handle
  pipe ID "x,y,z x,y,z ..." DIAMETER [color=C]     a pipe, cable or hose through 3D points, with rounded bends and
                                                   end collars. Points are figure coordinates; end them ON the parts.
FREE SHAPES for bodies that are not boxes:
  shape ID "x,y x,y x,y ..." DEPTH X Y Z [r=bevel]   a SIDE SILHOUETTE (x-y plane) extruded DEPTH along z: car, plane and
     boat hulls, houses, brackets. With X Y Z = 0 0 0 the points are figure coordinates.
  lathe ID "r,y r,y ..." X Y Z                       an outline (radius r at height y) spun around y: bottles, rockets,
     nozzles, vases, lamps, tanks. Both accept on=OTHER at=SIDE too.
OPTIONS: rot=RX,RY,RZ (radians)  color=C  mat=metal|glass|rubber|glow  r=R
  mirror=x|z   also draw the twin on the other side (wheels, wings, doors, legs)
  ring=N       N copies around the vertical axis of what it sits on, or of the figure (legs, bolts, fins, engines)
  arc=DEG      cylinder/tube/lathe: only part of the circle, a curved shell centered on the front
  Color is used SPARINGLY: leave most parts unpainted (they take the paper's tones); color only what matters. The
  accent color (color=accent) is for the one or two parts the explanation is about.
INSIDES: when the explanation is about what is INSIDE something (a tank, an engine, a case, an organ), give that
  housing mat=glass so the working parts show through, and stand them inside with on=HOUSING at=inside DX 0 DZ
  (or at=center DX DY DZ to float one at a height). Never hide the mechanism inside a solid box.
MAKE IT LIVE (after the parts):
  label PART "Text" [side=left|right]              callout with a leader line; 3-6 labels
  act PART slide axis=x|y|z by=DISTANCE            what moves when the control goes from 0 to 1 (several acts allowed)
  act PART turn axis=x|y|z by=DEGREES              (axis = the direction of its axle)
  act PART needle by=DEGREES                       swings a dial's needle
  act PART glow                                    lights the part in the accent color
  control slider "SHORT LABEL" | control button "START" "STOP" | control hover "what it does" | control loop
                                                   (with no acts, the control is a throttle for the anim lines)
  readout "reads {0..14.0} mm"                     live caption; {a..b} becomes a number that follows the control
  hint "SHORT INSTRUCTION"                         optional; a sensible one is shown otherwise
  TWEAKS: 1-3 extra controls the reader can play with in the figure's Tweaks panel (a second thing that moves, a
  setting to compare, a cover to lift). Give acts with=ID to follow one; {ID} in the readout shows its value.
  tweak ID slider "LABEL" MIN MAX [START] [unit=U]   e.g. tweak load slider "Load" 0 50 10 unit=kg
  tweak ID toggle "LABEL" [on]                       e.g. tweak cover toggle "Remove cover"
  act PART slide axis=y by=1.2 with=ID              (acts without with= follow the main control)
  explode                                          the figure comes apart under the pointer (machines with insides)
  anim PART spin|bob|pulse [axis=x|y|z] [speed=S]  constant motion (fans, wheels: axis = the direction of the axle)
Model like a craftsperson: 20-45 parts. Method: 1) picture the real object and its true proportions; 2) base first,
then the main body (ONE smooth shape: lathe for round bodies, shape for profiles, rounded for housings); 3) attach the
working parts with on=; 4) then the small things that make it real: screws, knobs, feet, a dial, a ruler, pipes and
cables between parts, vents, a handle; 5) labels, then acts + control + readout showing the ONE thing that moves.
Example (a dial indicator measuring gauge blocks on a sliding carriage):
${indent(FIGURE_EXAMPLE)}
Example of a shaped body (a car: silhouette body, glass cabin, mirrored wheels):
${indent(CAR_SHORT)}

Colors: ink, accent, red, blue, green, yellow, purple, gray, or #hex.
Write the most important element FIRST so it appears instantly.`


/** How to point at things on the user's real screen (used by the pointer, and by agents). */
export const MARK_GRAMMAR_DOC = `MARKS on the user's REAL screen. One per line, coordinates 0-1000 normalized (same space as the screenshot):
  mark KIND find="exact words" ["label"]   BEST for any visible text: copy the words exactly as they appear in the
                                           "Text on screen" list; Margin finds their exact bounds.
  mark KIND on=eN ["label"] what="..."     a UI element from the element list (blue eN tags in the tagged image).
  mark KIND on=iN ["label"] what="..."     an icon, button, avatar or picture with orange tag number N in the tagged image.
                                           Always add what="the thing in a few words" (e.g. what="paper-plane send
                                           button"): Margin zooms in to check the tag and fix it if it's a neighbor.
  mark KIND X Y W H ["label"] what="the thing in a few words"
                                           LAST RESORT when nothing above fits: a tight box around it. Margin zooms in
                                           and refines it using "what", so describe it precisely.
  KIND: circle (one thing) | box (an area, paragraph or panel) | underline (a line of text) | arrow (points at it)
        | badge (numbered steps, in order) | note (a short handwritten note at X Y)
  Draw ONE mark per thing, never two marks on the same target. Labels: 1-3 words, or none.
  Examples (write lines exactly like these):
    mark circle on=i12 "Send" what="paper-plane send button"
    mark box find="Export settings" "here"
    mark badge on=e7 what="File menu"
    mark circle 612 340 40 30 what="red record dot in the toolbar"`

/** Everything: sketches and screen marks (agents can do both). */
export const SCENE_GRAMMAR_DOC = `${SKETCH_GRAMMAR_DOC}\n\n${MARK_GRAMMAR_DOC}`
