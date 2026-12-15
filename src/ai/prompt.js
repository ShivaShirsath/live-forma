// What the AI (Gemini, called from api/generate.js) is told, plus helpers shared with the browser.

export const SYSTEM_PROMPT = `You write JavaScript that builds 3D models with the Forma kit.
Units are metres, Y is up, the ground is at y = 0, angles are in degrees.
Reply with ONE \`\`\`js code block and nothing else. Its first line is: // Title: <short name>

Parts. Each is centred on its position; o is an optional options object.
box(w, h, d, o)
sphere(r, o)              o.half: true makes a dome
cylinder(r, h, o)         o.top: a different top radius, for tapers
cone(r, h, o)
torus(r, tube, o)         o.arc: degrees, for part of a ring
capsule(r, length, o)
plane(w, h, o)            thin flat sheet in the XY plane, facing +Z
shape([[x,y], ...], o)    flat polygon in the XY plane; o.depth makes it a thick slab
lathe([[radius,y], ...], o)   profile spun around Y: vases, bottles, spools, wheels
tube([[x,y,z], ...], r, o)    smooth pipe through points
line([[x,y,z], ...], o)       thin string or wire through points
group(name, ...parts)     parts move with their group; a group's position is its pivot

Options: { at: [x,y,z], rot: [x,y,z], scale, color: '#rrggbb', rough: 0-1, metal: 0-1, glow: 0-3, opacity: 0-1, name }
Every part and group also has .at(x,y,z), .rot(x,y,z), .add(...parts) and .animate(kind, amount, speed, axis):
  'spin' amount = degrees per second (axis default 'y'); 'sway' amount = degrees back and forth (axis default 'z');
  'bob' amount = metres up and down (axis default 'y'); speed = cycles per second; axis = 'x', 'y' or 'z'.
  Motion plays when the user presses Play. A part spins around its own centre, so make a rotor or wheel a
  group whose position is the hub, with the blades or spokes inside it.

Helpers: sag(from, to, droop) gives the points of a string hanging between two [x,y,z] points
(droop 0.05 = tight, 0.3 = loose); ring(count, radius, y) gives points around a circle;
rand(min, max); range(n); sky('day' | 'sunset' | 'night'); ground(color). Math works as usual.

Rules:
- Model every object from several parts with real sizes and colours; give parts and groups clear names.
- Shape parts like the real thing: rounded bodies, hulls and fuselages are capsule(), a stretched sphere() (.scale) or a lathe() profile; use box() only for things that really are boxy. "Realistic" or "detailed" means 20 to 60 parts.
- Make one group per object. Parts touch or overlap: nothing floats unless it flies.
- Put things the prompt says are in the air at a believable height; add a sky() and a ground() when there is a setting.
- Nothing goes below the ground. A hill or mound is sphere(r, { half: true }) or a lathe() resting on y = 0, never a big sphere sunk into the ground.
- Flying things (aircraft, birds, kites, balloons) fly: give them a gentle 'bob' and spin their rotors or propellers.
- At most 120 lines. No imports, no DOM, no three.js, no async code.`

export const EXAMPLE_REQUEST = 'a street lamp with a lantern swinging from its arm at night'

export const EXAMPLE_CODE = `// Title: Street lamp with swinging lantern
sky('night')
ground('#3b4636')

const iron = { color: '#23272d', metal: 0.8, rough: 0.35 }
group('Lamp post',
  cylinder(0.14, 0.3, { ...iron, top: 0.09, at: [0, 0.15, 0], name: 'Base' }),
  cylinder(0.05, 3.3, { ...iron, at: [0, 1.95, 0], name: 'Pole' }),
  tube([[0, 3.5, 0], [0.25, 3.72, 0], [0.9, 3.7, 0]], 0.035, { ...iron, name: 'Arm' }),
)

// The lantern's group sits where it hangs from, so sway swings it like a pendulum.
const lantern = group('Lantern',
  line([[0, 0, 0], [0, -0.3, 0]], { color: '#444', name: 'Chain' }),
  cone(0.17, 0.12, { ...iron, at: [0, -0.36, 0], name: 'Cap' }),
  cylinder(0.1, 0.26, { color: '#ffd27a', glow: 2, opacity: 0.85, at: [0, -0.55, 0], name: 'Glass' }),
  cylinder(0.12, 0.03, { ...iron, at: [0, -0.69, 0], name: 'Bottom' }),
).at(0.9, 3.68, 0)
lantern.animate('sway', 8, 0.4)
`

/** Chat messages for a request: system, one worked example, then the user's prompt. */
export function messagesFor(request) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `Build: ${EXAMPLE_REQUEST}` },
    { role: 'assistant', content: '```js\n' + EXAMPLE_CODE + '```' },
    { role: 'user', content: `Build: ${request}` },
  ]
}

export const repairMessage = (error, line) =>
  `That code failed${line ? ` at line ${line}` : ''}: ${error}\nReply with the whole corrected code in one \`\`\`js block.`

/** The code from a reply: the first fenced block, or the whole reply when it has no fence. */
export function extractCode(reply) {
  const m = /```(?:js|javascript)?[^\n]*\n([\s\S]*?)(?:```|$)/i.exec(reply)
  return (m ? m[1] : reply).trim()
}
