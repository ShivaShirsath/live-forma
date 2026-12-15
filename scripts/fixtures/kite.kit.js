// Title: Kite and firki
sky('day')
ground('#7fa35a')

// Firki: a wooden spool of kite string on a handle, stuck upright in the grass.
const wood = { color: '#9a6232', rough: 0.6 }
group('Firki',
  cylinder(0.014, 0.7, { ...wood, at: [0, 0.35, 0], name: 'Handle' }),
  lathe([[0.02, -0.11], [0.13, -0.1], [0.13, -0.085], [0.06, -0.08], [0.06, 0.08], [0.13, 0.085], [0.13, 0.1], [0.02, 0.11]],
    { color: '#d9532b', rough: 0.5, at: [0, 0.82, 0], name: 'Spool' }),
  cylinder(0.075, 0.15, { color: '#f3efe4', rough: 0.95, at: [0, 0.82, 0], name: 'Wound string' }),
  sphere(0.025, { ...wood, at: [0, 0.94, 0], name: 'Knob' }),
)

// The kite: a diamond sail with two bamboo spars and a ribbon tail.
const sail = shape([[0, 0.55], [0.4, 0.05], [0, -0.6], [-0.4, 0.05]], { color: '#e8402f', rough: 0.7, name: 'Sail' })
const stripe = shape([[0, 0.55], [0.4, 0.05], [0, 0.05]], { color: '#f6c33b', rough: 0.7, at: [0, 0, 0.003], name: 'Stripe' })
const bamboo = { color: '#d8c08a', rough: 0.8 }
const kite = group('Kite',
  sail, stripe,
  cylinder(0.008, 1.15, { ...bamboo, at: [0, -0.025, -0.01], name: 'Spine' }),
  cylinder(0.008, 0.8, { ...bamboo, at: [0, 0.05, -0.01], rot: [0, 0, 90], name: 'Cross spar' }),
  line([[0, -0.6, 0], [0.12, -0.9, 0], [-0.1, -1.2, 0], [0.1, -1.5, 0], [0, -1.8, 0]], { width: 0.03, color: '#2f7de1', name: 'Tail' }),
  ...[-0.9, -1.2, -1.5].map((y, i) => box(0.16, 0.05, 0.01, { at: [i % 2 ? -0.1 : 0.1, y, 0], color: '#f6c33b', name: 'Tail bow' })),
).animate('sway', 7, 0.35)

const air = group('Flying kite', kite).at(5, 9, -6).rot(-15, -30, 0)
air.animate('bob', 0.15, 0.25)

// String from the spool up to the kite's bridle, with a little droop.
line(sag([0, 0.9, 0], [5, 8.9, -6], 0.06, 48), { color: '#fafafa', name: 'Kite string' })
