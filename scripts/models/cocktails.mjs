// Génère models/cocktails.model.json : décorations de verre en contreplaqué de 3 mm (fruits, parasol, flamant…) une forme par invité, son nom manuscrit découpé en bois dedans, deux plaques à scanner et une qui explique l'intégrale de Gauss, brûlées.
// Usage : node scripts/models/cocktails.mjs, ou npm run cnc dans C:/projet/cocktail. Le modèle contient les prénoms et la clé du Wi-Fi, versionnés, son choix. Les noms sont lus dans C:/projet/cocktail (`NAMES` de src/constants/party.ts) ; --noms=Ana,Bob pour d'autres.
// Police : Segoe Script grasse, lue dans Windows, jamais copiée dans le projet (police de Microsoft : usage personnel seulement).
// Méthode : chaque forme est une distance signée (mm, négative dans le bois) ; union = min, trou = max. Le contour à zéro est suivi sur une grille fine, puis allégé. L'épaississement des lettres et les congés sont alors exacts.
import { readFileSync, writeFileSync } from 'node:fs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import opentype from 'opentype.js'

const option = (key, usual) => process.argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3) ?? usual
const PARTY = 'C:/projet/cocktail/src/constants/party.ts'
/** Noms en plus de ceux du site, et leur forme, à sa demande. */
const MORE = [['Mat', 'cigarette'], ['Titi', 'oisillon'], ['Elyana', 'licorne'], ['Manu', 'chien'], ['Flo', 'perceuse'], ['Lolo', 'seringue'], ['Cyriel', 'toile'], ['Greg', 'integrale'], ['Alice', 'microscope'], ['Jack', 'camion'], ['Auriane', 'danseuse'], ['Charlie', 'dinosaure']]
const NAMES = option('noms') ? option('noms').split(',') : [...readFileSync(PARTY, 'utf8').match(/export const NAMES = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
const T = 3
const STEP = 0.15 // grille (mm)
const NECK = 1.6 // largeur de bois au moins, partout où la pièce se tient (mm)

// ---- distances ----
const U = (...f) => (x, y) => { let d = Infinity; for (const g of f) d = Math.min(d, g(x, y)); return d }
const I = (...f) => (x, y) => { let d = -Infinity; for (const g of f) d = Math.max(d, g(x, y)); return d }
const not = (f) => (x, y) => -f(x, y)
const cut = (f, ...holes) => I(f, ...holes.map(not))
const grow = (f, r) => (x, y) => f(x, y) - r
/** Union et intersection à angles arrondis de `k` mm. */
const blend = (k, ...f) => f.reduce((a, b) => (x, y) => { const [p, q] = [a(x, y), b(x, y)]; const h = Math.max(k - Math.abs(p - q), 0) / k; return Math.min(p, q) - (h * h * k) / 4 })
const soft = (k, ...f) => not(blend(k, ...f.map(not)))
const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r
const segment = (px, py, ax, ay, bx, by) => { const [dx, dy] = [bx - ax, by - ay]; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return [Math.hypot(px - ax - t * dx, py - ay - t * dy), t] }
/** Trait rond, de rayon `r0` à `r1`. */
const stroke = (pts, r0, r1 = r0) => (x, y) => { let best = Infinity; const n = pts.length - 1; for (let i = 0; i < n; i++) { const [d, t] = segment(x, y, ...pts[i], ...pts[i + 1]); best = Math.min(best, d - (r0 + ((r1 - r0) * (i + t)) / n)) } return best }
const polygon = (pts) => (x, y) => {
  let [d, odd] = [Infinity, false]
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [[ax, ay], [bx, by]] = [pts[j], pts[i]]
    d = Math.min(d, segment(x, y, ax, ay, bx, by)[0])
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
  }
  return odd ? -d : d
}
const curve = (a, b, c, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]] })
const oval = (cx, cy, rx, ry, turn = 0) => polygon(Array.from({ length: 64 }, (_, i) => { const a = (i * Math.PI) / 32, [u, v] = [rx * Math.cos(a), ry * Math.sin(a)]; return [cx + u * Math.cos(turn) - v * Math.sin(turn), cy + u * Math.sin(turn) + v * Math.cos(turn)] }))
/** Feuille le long d'une courbe, large de 2 × `wide` au milieu. */
const leaf = (a, b, c, wide, power = 0.8) => {
  const way = curve(a, b, c, 28)
  const side = (k) => way.map((p, i) => { const [q, s] = [way[Math.max(0, i - 1)], way[Math.min(way.length - 1, i + 1)]]; const l = Math.hypot(s[0] - q[0], s[1] - q[1]); const w = k * wide * Math.sin((Math.PI * i) / (way.length - 1)) ** power; return [p[0] - ((s[1] - q[1]) / l) * w, p[1] + ((s[0] - q[0]) / l) * w] })
  return polygon([...side(1), ...side(-1).slice(1, -1).reverse()])
}
const polar = (r, a, cx = 0, cy = 0) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)]

// ---- fente du verre : en V, elle se coince sur un bord de 2 à 3,5 mm ----
const SLOT = { deep: 15, mouth: 4.4, end: 2 }
const slot = (x, bottom) => U(
  polygon([[x - SLOT.end / 2, bottom - SLOT.deep + 1], [x + SLOT.end / 2, bottom - SLOT.deep + 1], [x + SLOT.mouth / 2, bottom + 0.01], [x + SLOT.mouth / 2 + 1.5, bottom + 3], [x - SLOT.mouth / 2 - 1.5, bottom + 3], [x - SLOT.mouth / 2, bottom + 0.01]]),
  disc(x, bottom - SLOT.deep + 1, SLOT.end / 2),
)
/** Bois plein autour de la fente. */
const tab = (x, top, bottom, half = 7) => grow(polygon([[x - half + 2, top], [x + half - 2, top], [x + half - 2, bottom - 2], [x - half + 2, bottom - 2]]), 2)

// ---- décorations : y vers le bas, la fente toujours en bas, à x = 0 ----
const wheel = (R, count, first, sweep, rind) => {
  const webs = Array.from({ length: count + 1 }, (_, i) => first + (i * sweep) / count)
  return webs.slice(1).map((a, i) => soft(2.5, disc(0, 0, R - rind), not(stroke([[0, 0], polar(R, webs[i])], 1.2)), not(stroke([[0, 0], polar(R, a)], 1.2)), not(disc(0, 0, 3.5)),
    // seulement son quartier
    (x, y) => { let d = ((Math.atan2(y, x) * 180) / Math.PI - (webs[i] + a) / 2) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return Math.abs(d) < sweep / count / 2 ? -9 : 9 }))
}
const spine = (R) => tab(0, R - SLOT.deep - 6, R + 4, 6.5)
const half = (R, count, rind) => {
  const flat = (x, y) => -y - 3
  return cut(soft(3, disc(0, 0, R), flat), ...wheel(R, count, 0, 180, rind).map((h) => soft(2, h, not(spine(R)), (x, y) => 0.6 - y)), slot(0, R))
}
const melon = () => {
  const [R, a, top] = [62, 29, -30]
  const wedge = grow(polygon([[0, top + 4], ...Array.from({ length: 25 }, (_, i) => polar(R - 3, 90 - a + (i * 2 * a) / 24, 0, top))]), 3)
  const band = (k) => stroke(Array.from({ length: 13 }, (_, i) => polar(R - 8, 90 + k * (9.5 + (i * (a - 14)) / 12), 0, top)), 0.9)
  const seed = (x, y, turn) => oval(x, y, 1.7, 3.2, turn)
  return cut(wedge, band(1), band(-1), seed(0, -9, 0), seed(-6, 4, 0.25), seed(6, 4, -0.25), seed(-13, 14, 0.35), seed(13, 14, -0.35), seed(0, 10, 0), slot(0, R + top))
}
const arc = (cx, cy, rx, ry, from, to) => Array.from({ length: 33 }, (_, i) => { const a = ((from + ((to - from) * i) / 32) * Math.PI) / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] })
/** Feuille de cannabis : sept folioles étroites, pointues, à dents tournées vers le bout, qui partent du même point. */
const cannabis = () => {
  const [ox, oy] = [0, 5]
  const fingers = [[0, 57, 5], [33, 52, 4.8], [-33, 52, 4.8], [66, 41, 4.2], [-66, 41, 4.2], [103, 24, 3], [-103, 24, 3]]
  const at = (turn, along, side) => { const a = (turn * Math.PI) / 180; return [ox + along * Math.sin(a) + side * Math.cos(a), oy - along * Math.cos(a) + side * Math.sin(a)] }
  const finger = ([turn, long, wide]) => {
    const teeth = Math.round(long / 5.2)
    const half = (t) => 1 + (wide - 1) * Math.sin(Math.PI * Math.min(1, t) ** 1.25) ** 1.35
    // chaque dent avance plus loin que le creux qui la suit : elle pointe vers le bout
    const edge = Array.from({ length: teeth - 1 }, (_, i) => { const [tip, dip] = [(i + 1.75) / (teeth + 0.4), (i + 1.35) / (teeth + 0.4)]; return [[tip * long, half(tip) * (tip < 0.4 ? 0.95 : 1.15)], [dip * long, half(dip) * 0.8]] }).flat()
    return grow(polygon([at(turn, 0, 1), ...edge.map(([l, w]) => at(turn, l, w)), at(turn, long, 0), ...edge.reverse().map(([l, w]) => at(turn, l, -w)), at(turn, 0, -1)]), 0.35)
  }
  // nervure : une fente fine, jamais jusqu'au bout
  const veins = fingers.filter(([, long]) => long > 30).map(([turn, long]) => stroke([at(turn, long * 0.34, 0), at(turn, long * 0.72, 0)], 0.65, 0.45))
  return cut(blend(0.8, ...fingers.map(finger), disc(ox, oy, 2.6), stroke([[ox, oy], [0, 24]], 1.9, 2.6), tab(0, 21, 38)), ...veins, slot(0, 38))
}
/** Un string : l'élastique en ovale, le devant en dentelle. */
const thong = () => {
  const front = (x) => -20 + 9 * Math.sqrt(1 - (x / 34) ** 2)
  const side = curve([-21, front(21)], [-6, -2], [-3.6, 24])
  const cloth = polygon([...side, ...side.map(([x, y]) => [-x, y]).reverse(), ...Array.from({ length: 21 }, (_, i) => [21 - i * 2.1, front(21 - i * 2.1)])])
  const heart = polygon(Array.from({ length: 48 }, (_, i) => { const a = (i * Math.PI) / 24; return [0.27 * 16 * Math.sin(a) ** 3, 2 - 0.27 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))] }))
  const bows = [-1, 1].flatMap((k) => [oval(k * 38, -25.5, 5.2, 3, k * -0.6), oval(k * 39, -16, 5.2, 3, k * 0.6), disc(k * 34, -20.5, 2.6)])
  const lace = [-11, -5.5, 0, 5.5, 11].map((x) => disc(x, front(x) + 4.6, 1))
  return cut(blend(0.8, stroke(arc(0, -20, 34, 9, 0, 360), 1.7), cloth, ...bows, tab(0, 18, 37)), heart, ...lace, ...[-1, 1].flatMap((k) => [disc(k * 39, -26, 1.1), disc(k * 40, -15.4, 1.1)]), slot(0, 37))
}
/** Rouleau de papier toilette, une feuille qui pend. */
const roll = () => {
  const body = U(oval(0, -24, 26, 9), polygon([[-26, -24], [26, -24], [26, 12], [-26, 12]]), oval(0, 12, 26, 9))
  const sheet = polygon([[9, -14], [26, -20], [26, 32], [23.2, 29.5], [20.3, 32], [17.5, 29.5], [14.7, 32], [11.8, 29.5], [9, 32]])
  const holes = [
    oval(0, -24, 8, 2.9), stroke(arc(0, -24, 16.5, 5.6, 200, 340), 0.55), stroke(arc(0, -24, 16.5, 5.6, 20, 160), 0.55),
    stroke(arc(0, -21.5, 24, 9, 24, 172), 0.6), // le bord du dessus
    stroke([[8.4, -6], [8.4, 16]], 0.6), ...[11.8, 16.4, 21].map((x) => stroke([[x, 9], [x + 1.6, 9]], 0.55)), // la feuille et ses pointillés
    disc(-14, -2, 1.7), disc(-2, -2, 1.7), stroke(arc(-8, 1.5, 5.5, 5, 15, 165), 0.8),
  ]
  return cut(blend(0.8, body, sheet, tab(-2, 14, 38)), ...holes, slot(-2, 38))
}
/** Champignon atomique, le trèfle de la radioactivité dans le chapeau. */
const mushroom = () => {
  const cap = [[0, -35, 14], [-14, -31, 10.5], [14, -31, 10.5], [-24, -23, 8], [24, -23, 8], [-12, -20, 8], [12, -20, 8], [0, -18, 8]].map((c) => disc(...c))
  const column = polygon([...curve([-8, -16], [-4, 4], [-12, 27]), ...curve([12, 27], [4, 4], [8, -16])])
  const dust = [[-28, 28, 5.5], [-20, 24, 6.5], [-10, 26, 7], [10, 26, 7], [20, 24, 6.5], [28, 28, 5.5]].map((c) => disc(...c))
  const blade = (a) => polygon([...Array.from({ length: 13 }, (_, i) => polar(9.4, a - 30 + i * 5, 0, -35)), polar(3.7, a + 30, 0, -35), polar(3.7, a, 0, -35), polar(3.7, a - 30, 0, -35)])
  const puffs = [arc(-17, -29, 5.5, 5.5, 150, 260), arc(17, -29, 5.5, 5.5, 30, -80), arc(-24, -22.5, 4.2, 4.2, 40, 160), arc(24, -22.5, 4.2, 4.2, 140, 20), arc(-11, -20, 4.4, 4.4, 40, 150), arc(11, -20, 4.4, 4.4, 140, 30), arc(-20, 24.5, 3.2, 3.2, 180, 300), arc(20, 24.5, 3.2, 3.2, 0, -120)]
  return cut(blend(1, ...cap, column, oval(0, -2, 18, 4.4), ...dust, polygon([[-30, 27], [30, 27], [30, 32], [-30, 32]]), tab(0, 26, 41)),
    disc(0, -35, 1.7), ...[90, 210, 330].map(blade), ...puffs.map((p) => stroke(p, 0.6)), stroke(arc(0, -4, 14, 4, 25, 155), 0.55), stroke([[-2, 5], [-3.6, 20]], 0.6), stroke([[2, 5], [3.6, 20]], 0.6), slot(0, 41))
}
/** La pyramide à l'œil : l'iris pend à la paupière du haut, des rayons autour. */
const pyramid = () => {
  const [ex, ey] = [0, -13]
  const eye = I(disc(ex, ey + 9, 15.5), disc(ex, ey - 9, 15.5))
  const iris = U(disc(ex, ey, 4.6), stroke([[ex, ey], [ex, ey - 8]], 1.8))
  const rays = Array.from({ length: 9 }, (_, i) => { const a = -170 + i * 20; return stroke([polar(12, a, 0, -14), polar(i % 2 ? 41 : 35, a, 0, -14)], 1.7, 0.9) })
  const brick = (y, xs) => [stroke([[-Math.max(...xs) - 3.5, y], [Math.max(...xs) + 3.5, y]], 0.5)]
  const joints = [[0.8, 5.2, [-10, 10]], [8.2, 12.6, [-19, 19]]].flatMap(([a, b, xs]) => xs.map((x) => stroke([[x, a + 0.8], [x, b - 0.8]], 0.5)))
  return cut(blend(0.6, grow(polygon([[0, -41], [33, 16], [-33, 16]]), 1.5), ...rays, tab(0, 10, 35)), cut(eye, iris), disc(ex, ey, 1.7), ...brick(-1.6, [12]), ...brick(6.8, [16.5]), ...joints, slot(0, 35))
}
/** 42, la réponse à la grande question sur la vie, l'univers et le reste. */
const answer = () => {
  const four = [[[-20, -42], [-33, -8], [-4, -8]], [[-11, -24], [-11, 12]]]
  const two = [...arc(19, -30, 11.5, 11.5, 195, 390), [6.5, 11.5], [32, 11.5]]
  const holes = [[[-20, -42], [-33, -8], [-17.5, -8]], [[-11, -24], [-11, -14.5]], [[-11, -1.5], [-11, 10]], two].map((p) => stroke(p, 0.6))
  return cut(blend(0.6, ...four.map((p) => stroke(p, 4.6)), stroke(two, 4.6), stroke([[-34, 19], [36, 19]], 3), tab(0, 19, 38)), ...holes, slot(0, 38))
}
/** Grenade à main : quadrillage, cuillère, goupille et son anneau. */
const grenade = () => {
  const wall = (k, y) => k * 7.2 * Math.sqrt(1 - ((y - 4) / 27) ** 2)
  const grid = [
    ...[[-14, -10.5], [-5.5, 0.5], [5.5, 11.5], [16.5, 20.5]].flatMap(([a, b]) => [-1, 1].map((k) => stroke(Array.from({ length: 5 }, (_, i) => { const y = a + ((b - a) * i) / 4; return [wall(k, y), y] }), 0.7))),
    ...[[-8, 13.5], [3, 16], [14, 14]].flatMap(([y, end]) => [[-end, -10], [-4.6, 4.6], [10, end]].map(([a, b]) => stroke([[a, y], [b, y]], 0.7))),
  ]
  const lever = stroke([[-4, -33], [8, -33], ...curve([8, -33], [21, -31], [24.5, -14]), [25.5, 4]], 2.3, 1.7)
  const ring = cut(disc(-19, -27, 7.6), disc(-19, -27, 4.9))
  return cut(blend(0.8, oval(0, 4, 20, 25), polygon([[-7.5, -28], [7.5, -28], [9, -16], [-9, -16]]), grow(polygon([[-6, -34], [6, -34], [6, -26], [-6, -26]]), 1.5), lever, ring, stroke([[-13, -27], [-4, -27]], 1.4), tab(0, 22, 42)), ...grid, stroke([[-5.5, -21.5], [5.5, -21.5]], 0.6), disc(0, -29.5, 1.5), slot(0, 42))
}
/** Un doigt d'honneur, vu du dos de la main : le majeur levé, les autres doigts repliés, une manche. */
const middle = () => {
  const palm = grow(polygon([[-13, 2], [16, 2], [14, 18], [9, 27], [-9, 27], [-14, 18]]), 5)
  const fingers = [stroke([[-1.5, 2], [-1.5, -47]], 5.8, 5.2), stroke([[-13, 6], [-13, -9]], 5.4), stroke([[10, 6], [10, -8]], 5.4), stroke([[20, 8], [19.6, -3]], 4.7)]
  const thumb = stroke([...curve([-10, 22], [-24, 18], [-26, 0])], 5.4, 4.4)
  const sleeve = grow(polygon([[-16, 30], [16, 30], [17, 38], [-17, 38]]), 2)
  const holes = [
    stroke([[-7.4, -12], [-7.4, 5]], 0.6), stroke([[4.4, -12], [4.4, 5]], 0.6), stroke([[15.3, -7], [15.3, 7]], 0.6), // entre les doigts
    stroke(curve([-20.4, 0], [-18.5, 9], [-12.5, 14]), 0.6), // le pouce
    stroke([[-3.6, -47], ...arc(-1.5, -45, 2.1, 2.4, 180, 0), [0.6, -47]], 0.5), // l'ongle
    ...[-28, -23.8].map((y) => stroke(curve([-4, y], [-1.5, y - 1.6], [1, y]), 0.5)), // les plis
    ...[-13, 10].map((x) => stroke(curve([x - 2.4, -4], [x, -6], [x + 2.4, -4]), 0.5)),
    ...[-11, 11].map((x) => disc(x, 34, 1.3)), // deux boutons
  ]
  return cut(blend(0.8, palm, ...fingers, thumb, sleeve, tab(0, 28, 44)), ...holes, slot(0, 44))
}
/** Pierre tombale, RIP à jour : le R et le P gardent un pont, sinon leur milieu tomberait. */
const tomb = () => {
  const stone = U(disc(0, -18, 24), polygon([[-24, -18], [24, -18], [24, 30], [-24, 30]]))
  const loop = (x) => [[x, 4], [x, -14], [x + 4.6, -14], ...arc(x + 4.6, -9.6, 4.2, 4.4, -90, 90).slice(1)]
  const grass = [-32, -28.5, -25, 25, 28.5, 32].map((x, i) => stroke([[x * 0.97, 28], [x * 1.04, [20, 15, 19, 17, 14, 21][i]]], 1.5, 0.7))
  const holes = [
    stroke(loop(-15.4), 1.15), stroke([[-10.6, -5.2], [-6.6, 4]], 1.15), stroke([[0, -14], [0, 4]], 1.15), stroke(loop(6), 1.15),
    stroke([[0, -34], [0, -22]], 1.2), stroke([[-4, -30], [4, -30]], 1.2),
    stroke(arc(0, -18, 19.6, 19.6, 196, 250), 0.6), stroke(arc(0, -18, 19.6, 19.6, 290, 344), 0.6),
    stroke([[25, 7], [18.5, 10], [19.5, 14], [13, 17]], 0.75, 0.4), // une fissure
  ]
  return cut(blend(1, stone, oval(0, 31, 35, 6), ...grass, tab(0, 24, 40)), ...holes, slot(0, 40))
}
const palm = () => {
  const trunk = curve([-6, 26], [-10, 0], [6, -20])
  const ends = [[-31, -14, -12, -34], [-24, -32, -8, -38], [2, -44, -2, -34], [30, -36, 18, -44], [37, -16, 24, -36], [27, -1, 25, -20], [-17, 0, -11, -18]]
  const isle = I(oval(0, 38, 31, 26), (x, y) => y - 36)
  const nut = [disc(3, -14, 3.6), disc(10, -14.5, 3.6)]
  const rings = [0.24, 0.42, 0.6, 0.76].map((t) => { const p = trunk[Math.round(t * 24)]; return stroke([[p[0] - 1.1, p[1] + 0.5], [p[0] + 1.1, p[1] - 0.5]], 0.6) })
  return cut(blend(1.8, isle, stroke(trunk, 4.2, 2.8), ...ends.map(([x, y, a, b]) => leaf([6, -20], [a, b], [x, y], 4, 0.7)), ...nut), ...rings, stroke(curve([-24, 32], [-18, 29], [-11, 32]), 0.8), stroke(curve([11, 32], [18, 29], [24, 32]), 0.8), slot(0, 36))
}
const DECOS = [
  ['DH', 'Doigt', middle(), 44], ['TO', 'Tombe', tomb(), 40], ['OR', 'Orange', half(38, 6, 4), 38], ['PA', 'Pastèque', melon(), 32],
  ['GR', 'Grenade', grenade(), 42], ['FE', 'Feuille', cannabis(), 38], ['PQ', 'Rouleau', roll(), 38], ['NU', 'Atomique', mushroom(), 41],
  ['PL', 'Palmier', palm(), 36], ['QD', 'Quarante-deux', answer(), 38], ['IL', 'Illuminati', pyramid(), 35], ['ST', 'String', thong(), 37],
]

// ---- une forme par personne, son nom découpé dedans ----
// `shape` : la silhouette, dont on garde un cadre ; `base` : hauteur du trait sous le nom ; `inside` : bois coupé au bord de la silhouette ; `outside` : bois qui en dépasse ; `free` : place laissée au nom ; `cx` : son milieu.
const both = (make) => [make(-1), make(1)]
const star = (cx, cy, R, r = R * 0.45) => polygon(Array.from({ length: 10 }, (_, i) => polar(i % 2 ? r : R, -90 + i * 36, cx, cy)))
const heart = (cx, cy, k) => polygon(Array.from({ length: 72 }, (_, i) => { const a = (i * Math.PI) / 36; return [cx + k * 16 * Math.sin(a) ** 3, cy - k * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))] }))
const gem = (x, top, bottom, w) => polygon([[x, top], [x + w, (top + bottom) / 2], [x, bottom], [x - w, (top + bottom) / 2]])
/** Signe infini, un pont dans chaque boucle. */
const infinity = (cx, cy, a) => [[0.98, Math.PI + 0.4], [Math.PI + 0.98, 2 * Math.PI + 0.4]].map(([from, to]) => stroke(Array.from({ length: 41 }, (_, i) => { const t = from + ((to - from) * i) / 40; const d = 1 + Math.sin(t) ** 2; return [cx + (a * Math.cos(t)) / d, cy + (a * 1.15 * Math.sin(t) * Math.cos(t)) / d] }), 0.6))
/** ∫ e^(-x²) dx de -∞ à +∞ = √π, en traits. */
/** Côte de la Corse : Natural Earth au 1:10 000 000, domaine public , ramenée à 108 mm du nord au sud. */
const CORSICA = [[-23.2,-0.5],[-22.8,-1.3],[-24.2,-2.2],[-24,-2.7],[-22.1,-2.8],[-17.3,-4.7],[-17.3,-5.2],[-19.9,-6.8],[-20.4,-7.7],[-21.1,-7.1],[-21.4,-7.4],[-21.6,-7.8],[-19.9,-8.9],[-20.9,-9.8],[-23.9,-8.9],[-23.5,-9.5],[-24,-11.5],[-23.9,-12.1],[-21.6,-12.1],[-20.9,-14],[-18.7,-14.8],[-18.7,-16.3],[-17.8,-17.6],[-18.9,-18.1],[-18.3,-20.1],[-15.9,-21.4],[-16.3,-24.6],[-15.6,-23.7],[-14.9,-24.1],[-13.3,-23.1],[-12.7,-23.5],[-11.6,-24.9],[-11.8,-26.3],[-9.9,-26.4],[-6.8,-27.9],[-1.4,-29.1],[-0.1,-29.9],[0.1,-31.1],[3.2,-34.4],[5.5,-34.6],[8.9,-33.8],[10.6,-32.5],[11.7,-30.7],[14.1,-35.5],[13.6,-36.9],[13.7,-39.3],[12.2,-41.4],[13.6,-43.1],[13.4,-45.5],[14.9,-47.2],[13.9,-51.1],[14.3,-52],[14.9,-52.5],[17.9,-52.8],[19.8,-51.1],[19.4,-49.3],[20.1,-48],[20.8,-39],[18.7,-28.5],[19.4,-28.1],[19.4,-26.3],[20.5,-24.6],[22.2,-23.7],[21,-26.6],[22.9,-23.5],[23.2,-16.6],[23.7,-15.2],[23,-11.2],[24.4,-6.1],[24.4,3.5],[23.7,6.2],[16.8,16],[16.8,31.9],[15.1,34],[15.8,34],[15.5,35.8],[14.1,36.2],[14.3,37.6],[11.7,37.1],[11.1,38.3],[11,38.9],[11.7,39.3],[14.1,38.6],[14.6,39.1],[14.4,40],[11.1,43.1],[10.3,43.3],[10.3,45.1],[11,45.8],[10.3,46.9],[10.6,47.3],[7.7,48.6],[8.4,49.9],[7.7,51.2],[9.6,49.9],[9.1,52],[7.5,54],[4.9,52.3],[2.2,51.6],[2.7,49.8],[3.4,49.5],[0.8,47.7],[1.5,46.4],[-0.6,47.7],[-0.6,46.9],[-1.4,47.3],[-2.3,46.3],[-5.4,46],[-8.9,43.6],[-9.7,43.6],[-10.1,43.3],[-9.4,42.4],[-12.1,41.6],[-12.1,40.1],[-13,39.3],[-12,36.3],[-11.1,36.7],[-8.5,35.5],[-6.1,32.7],[-12.5,31.6],[-13.2,30.9],[-12.7,29.6],[-17,30.5],[-16.6,29.6],[-18.9,29.1],[-16.3,28.2],[-15.8,27],[-16.3,25.6],[-14.2,25.2],[-12.7,24.3],[-13.3,23.3],[-14.4,22.9],[-12.3,22.1],[-13,21.2],[-11.8,18.9],[-13.7,17.2],[-20.9,19.3],[-21.3,18.5],[-20.6,17.4],[-22.1,15],[-18.9,14.3],[-18.5,12],[-14.7,10.1],[-14.6,9.3],[-16.8,5.9],[-18.7,6.1],[-19.2,5],[-22.1,4.3],[-21.8,3.5],[-23.5,3],[-21.8,2.1],[-21.8,1.7],[-23.2,1.7],[-22.5,0.3]]
/** Une perruche posée sur le cadre, tête à droite. */
const PARAKEET = (() => {
  // repère du corps : `u` vers la queue, `v` vers le ventre
  const at = (u, v) => [-0.78 * u + 0.62 * v, -14 + 0.62 * u + 0.78 * v]
  const body = blend(3, oval(0, -14, 12.5, 23, 0.9), disc(14, -32, 11.5), polygon([[-10, -12], [-14, 3], [-46, 4.5], [-47, 1]]))
  const beak = U(disc(24.5, -30.5, 3.8), stroke(curve([25, -31], [29.5, -29], [27.6, -23.6]), 2.4, 0.8))
  const feet = [-1, 7].map((x) => stroke([[x, -4], [x + 1, 12]], 1.6))
  const feather = (u, v) => stroke([at(u - 2, v - 2.6), ...curve(at(u + 1, v - 2.4), at(u + 4, v), at(u + 1, v + 2.4), 10), at(u - 2, v + 2.6)], 0.5)
  const holes = [
    disc(16.5, -35.5, 1.8), ...[[9.5, -24.5], [14, -23.5], [18.4, -24.8]].map(([x, y]) => disc(x, y, 0.9)),
    ...[-37.5, -33.8, -30].map((y, i) => stroke(curve([6.6 - i * 0.4, y], [8.6, y - 1.4], [11, y], 10), 0.5)),
    stroke(curve(at(-9, 1), at(2, 12), at(19, 2)), 0.6), ...[[-3, -3.5], [4.5, -6], [4.5, 1.2], [12, -3.2]].map((p) => feather(...p)),
    stroke([[-22, -2], [-41, 2]], 0.6),
  ]
  return cut(U(blend(1, body, ...feet), beak), ...holes)
})()
/** Plant de tomates sorti du pot : la tige, trois tomates pendues, des feuilles. */
const TOMATOES = (() => {
  const fruits = [[-19, -9, 8.2], [18, -20, 8.2], [-15, -38, 7]]
  const trusses = [[[0, -14], [-12, -28], [-19, -14]], [[0, -26], [11, -39], [18, -26]], [[1, -42], [-9, -53], [-15, -42]]].map((p) => stroke(curve(...p), 1.5))
  const leaves = [[[0, 0], [14, -8], [31, -4], 5.5], [[0, -20], [-16, -27], [-34, -26], 5], [[1, -38], [14, -45], [30, -42], 5], [[1, -46], [5, -56], [2, -66], 5], [[0, 4], [-10, 4], [-34, 4], 0]].filter((l) => l[3]).map((l) => leaf(...l))
  const marks = fruits.flatMap(([x, y, R]) => [...[-1, 0, 1].map((k) => stroke([[x + k * 1.2, y - R + 3.4], [x + k * 4.2, y - R + 5.4 + (k ? 0 : 1.4)]], 0.55)), stroke(arc(x, y, R - 2.8, R - 2.8, 20, 80), 0.55)])
  const veins = [[[9, -5.6], [24, -5.2]], [[-10, -24.4], [-26, -26]], [[10, -42.4], [23, -43]], [[2.9, -51], [3, -61]]].map((p) => stroke(p, 0.5))
  return cut(blend(0.6, stroke(curve([0, 9], [-1.5, -18], [1, -48]), 2.4, 1.7), ...trusses, ...fruits.map((c) => disc(...c)), ...leaves), ...marks, ...veins)
})()
const SHIELD = polygon([[-22, -67], [22, -67], [36, -50], [0, -6], [-36, -50]])
const GAUSS = [
  stroke([...curve([-40.5, -13], [-42.5, -19], [-46, -14]), ...curve([-46, -14], [-47.5, -2], [-50, 11]).slice(1), ...curve([-50, 11], [-52, 17], [-55.5, 12]).slice(1)], 0.95),
  ...infinity(-30, -14, 7), stroke([[-46, 14], [-41.6, 14]], 0.6), ...infinity(-32.5, 14, 7),
  stroke(arc(-23, 3, 5.2, 5.6, 0, -315), 0.9), stroke([[-28, 3], [-21.6, 3]], 0.85),
  stroke([[-16, -7], [-12, -7]], 0.65), stroke([[-9.4, -10.4], [-4, -3.6]], 0.7), stroke([[-4, -10.4], [-9.4, -3.6]], 0.7),
  stroke([...arc(-0.2, -13, 1.9, 1.9, 190, 370), [-2.2, -8.6], [2.4, -8.6]], 0.6),
  stroke(arc(6.4, 3.4, 4.4, 5, -25, -272), 0.9), stroke([[10.8, -8], [10.8, 8.4]], 0.9),
  stroke([[15, -1.6], [22, 8.4]], 0.9), stroke([[22, -1.6], [15, 8.4]], 0.9),
  stroke([[27, 1.2], [33.5, 1.2]], 0.85), stroke([[27, 5.8], [33.5, 5.8]], 0.85),
  stroke([[37, 2.6], [38.8, 1.4], [41.4, 9], [44.4, -10], [56, -10]], 0.9),
  stroke([[45.6, -3.4], [55.4, -4]], 0.85), stroke([[48.2, -3.4], [47.4, 8.4]], 0.85), stroke([...curve([52.6, -3.8], [52, 7], [55, 8.2])], 0.85),
]
const CORNERS = Array.from({ length: 8 }, (_, i) => 22.5 + i * 45)
/** Un tour de toile : huit coins, le fil creusé entre deux. */
const thread = (R) => CORNERS.flatMap((a) => Array.from({ length: 8 }, (_, i) => polar(R * (1 - 0.13 * Math.sin((i * Math.PI) / 8)), a + (i * 45) / 8)))
const SHAPES = {
  perruche: { base: 38, shape: grow(polygon([[-36, 14], [36, 14], [36, 40], [-36, 40]]), 4), outside: [PARAKEET] },
  oisillon: { base: 4, shape: disc(0, 0, 41),
    outside: [stroke(curve([0, -39], [-1, -47], [-8, -50]), 1.6, 1.2), stroke([[0, -39], [0, -53]], 1.6, 1.2), stroke(curve([0, -39], [1, -47], [8, -50]), 1.6, 1.2), ...both((k) => leaf([k * 38, -4], [k * 58, 2], [k * 51, 24], 8)), ...both((k) => stroke([[k * 16, 37], [k * 18, 47]], 1.7)), ...both((k) => stroke([[k * 12.5, 48], [k * 24, 48]], 1.6))],
    inside: [grow(polygon([[-11, 5], [11, 5], [0, 20]]), 1.5), stroke([[0, 19], [0, 40]], 1.1)], holes: [stroke([[-6.4, 10.5], [6.4, 10.5]], 0.7)] },
  heros: { base: 13, hang: true, shape: grow(polygon([[-41, -5], [41, -5], [41, 15], [-41, 15]]), 4),
    outside: [
      cut(SHIELD, grow(SHIELD, -3.2)),
      I(blend(1, stroke([...curve([17, -48], [18, -60.4], [0, -60.4]), ...curve([0, -60.4], [-20, -59], [-19, -50]).slice(1), ...curve([-19, -50], [-17, -43], [0, -42]).slice(1), ...curve([0, -42], [18, -40], [11, -31]).slice(1), ...curve([11, -31], [4, -23], [-7, -31]).slice(1)], 4), polygon([[20.5, -50], [13.5, -44], [13, -50]])), SHIELD)] },
  corse: { base: 38, shape: grow(polygon([[-36, 14], [36, 14], [36, 40], [-36, 40]]), 4), outside: [grow(polygon(CORSICA.map(([x, y]) => [x * 0.68, y * 0.68 - 23.5])), 0.5)] },
  epee: { hang: true, base: 6, cx: 6, free: (x) => -29 - x, shape: grow(polygon([[-33, -16], [42, -16], [64, -2], [42, 12], [-33, 12]]), 1),
    outside: [grow(polygon([[-36, -27], [-32, -27], [-32, 23], [-36, 23]]), 2), disc(-34, -28, 4), disc(-34, 24, 4), grow(polygon([[-58, -5], [-36, -5], [-36, 1], [-58, 1]]), 1.5), disc(-61, -2, 6.5)],
    inside: [(x, y) => 6 - y, (x) => x + 31],
    holes: [disc(-61.5, -2, 2.6), ...[-52, -47, -42].map((x) => stroke([[x - 0.7, -0.4], [x + 0.7, -3.6]], 0.7))] },
  papillon: { base: 1, shape: blend(4, ...both((k) => oval(k * 26, -14, 27, 21, k * -0.45)), ...both((k) => oval(k * 20, 20, 19, 17, k * 0.4)), oval(0, 4, 14, 24)),
    outside: both((k) => blend(1, stroke(curve([k * 1, -18], [k * 3, -36], [k * 14, -44]), 1.3), disc(k * 14, -44, 2.6))),
    inside: [stroke([[0, 0], [0, 30]], 3), ...both((k) => stroke([[0, 6], [k * 42, 17]], 1.1)), ...both((k) => stroke([[0, 13], [k * 26, 40]], 1.1))] },
  guitare: { base: 2, cx: -20, shape: blend(9, oval(-33, 0, 27, 28), oval(4, 0, 20, 22)),
    outside: [grow(polygon([[20, 1], [52, 2], [52, 9], [20, 10]]), 1), grow(polygon([[51, 0], [66, -2.5], [66, 13.5], [51, 11]]), 1), ...[54.5, 59.5, 64.5].flatMap((x) => [stroke([[x, 0], [x, -5.6]], 1.3), stroke([[x, 11], [x, 16.6]], 1.3)])],
    holes: [28, 34.5, 40.5, 46].map((x) => stroke([[x, 3.6], [x, 7.4]], 0.6)),
    inside: [stroke([[-60, 9], [26, 9]], 1), stroke([[-60, 14.8], [26, 14.8]], 1), grow(polygon([[-47, 2], [-43, 2], [-43, 18], [-47, 18]]), 1), cut(disc(-9, 9, 8), disc(-9, 9, 5.4))] },
  biberon: { base: 5, cx: -10, shape: grow(polygon([[-46, -18], [26, -18], [26, 17], [-46, 17]]), 5),
    outside: [grow(polygon([[31, -15], [36, -15], [36, 14], [31, 14]]), 2), blend(3, oval(39, -0.5, 6, 11), oval(47, -0.5, 6, 4.5))],
    inside: [-42, -34, -26, -18, -10, -2, 6, 14, 22].map((x, i) => stroke([[x, i % 2 ? 13 : 5], [x, 22]], 1.1)) },
  micro: { base: -8, shape: disc(0, -15, 38),
    outside: [grow(polygon([[-19, 20], [19, 20], [19, 25], [-19, 25]]), 1.5), polygon([[-16, 24], [16, 24], [12.5, 36], [-12.5, 36]])],
    holes: both((k) => stroke([[k * 5.5, 23.4], [k * 16, 23.4]], 0.7)),
    inside: [-1, 1].flatMap((k) => [-54, -42, -30, -18, -6, 6, 18, 30, 42, 54].map((x) => I(stroke([[x - k * 40, -34], [x + k * 40, 46]], 1), (_, y) => -7 - y))) },
  cigarette: { base: 10, cx: 10, free: (x) => -22 - x, shape: grow(polygon([[-52, -13], [42, -13], [42, 12], [-52, 12]]), 3),
    outside: [polygon([[44, -16], [52, -16], [55, -11], [51.5, -6], [56, -1], [52, 4], [55, 9], [51, 15], [44, 15]]), stroke([...curve([50, -14], [62, -24], [53, -34]), ...curve([53, -34], [43, -44], [54, -53]).slice(1), ...curve([54, -53], [61, -59], [55, -65]).slice(1)], 2, 1.1)],
    inside: [(x) => x + 24],
    holes: [stroke([[-27.6, -10], [-27.6, 9]], 0.7), stroke([[46.4, -10], [46.4, 9]], 0.7), ...[[-48, -8], [-40, -9], [-33, -6], [-44, -1], [-36, 1], [-49, 5], [-41, 8], [-33, 7]].map(([x, y]) => disc(x, y, 1.1))] },
  couronne: { base: 14, shape: grow(polygon([[-41, 29], [-46, -26], [-23, -8], [0, -40], [23, -8], [46, -26], [41, 29]]), 3),
    outside: [[-47, -30], [0, -45], [47, -30]].map(([x, y]) => disc(x, y, 4.6)), inside: [-30, -15, 0, 15, 30].map((x) => gem(x, 13, 32, 5)) },
  tomate: { hang: true, base: 36, shape: grow(polygon([[-41, 17], [41, 17], [37, 40], [-37, 40]]), 3.5), outside: [(x, y) => TOMATOES(x, y - 6)] },
  baleine: { base: 5, cx: -6, shape: blend(6, soft(4, oval(-6, 0, 46, 33), (x, y) => y - 23), stroke(curve([32, 12], [53, 10], [50, -16]), 9, 5)),
    outside: [...both((k) => leaf([50, -17], [50 + k * 6, -24], [50 + k * 13, -26], 5)), stroke(curve([-6, -31], [-6, -46], [-17, -45]), 1.6, 1.3), stroke(curve([-6, -31], [-6, -46], [5, -45]), 1.6, 1.3)],
    inside: [stroke(curve([-54, 7], [-35, 25], [-26, 5]), 1.3), ...[-16, -8, 0, 8, 16, 24].map((x) => stroke([[x, 6], [x - 4, 24]], 1.1))] },
  loup: { base: 5, shape: grow(polygon([0, 1].flatMap((flip) => { const half = [[0, -26], [12, -29], [33, -56], [37, -22], [46, 6], [38, 7], [40, 19], [27, 20], [13, 40], [0, 42]]; return flip ? half.slice(1, -1).reverse().map(([x, y]) => [-x, y]) : half })), 1.5),
    inside: [grow(polygon([[-7.5, 30], [7.5, 30], [3, 37], [-3, 37]]), 1.8), stroke([[0, 36], [0, 43]], 1.6), ...both((k) => stroke([[k * 11, 6], [k * 7, 30]], 1.2)), ...both((k) => grow(polygon([[k * 15, 7], [k * 31, 7], [k * 17, 14]]), 0.8)), ...both((k) => stroke([[k * 8, 24], [k * 24, 22]], 1.1))] },
  licorne: { base: 8, shape: grow(polygon([[-42, -10], [42, -10], [42, 21], [-42, 21]]), 5),
    outside: [
      grow(polygon([[-22, -13], [-20, -28], [-13, -42], [-4, -50], [-2, -59], [3, -51], [7, -49], [24, -32], [27, -26], [24, -21.5], [18, -21], [10, -26], [5, -25], [5, -18], [10, -13]]), 1),
      polygon([[2, -50], [10, -43], [21, -67]]),
      ...[[-6, -53, 5], [-14, -47.5, 6], [-20.5, -38.5, 6.5], [-25, -27.5, 6.8], [-28, -16, 6.5]].map(([x, y, q]) => disc(x, y, q)),
      star(34, -17, 8, 3.8)],
    holes: [stroke(curve([4, -40.6], [7.4, -37], [11, -39.4]), 0.7), disc(23, -26.6, 1), ...[[-10, -46, -5, -51], [-16.4, -36.5, -12.6, -42.5], [-20.4, -25, -18, -32], [-22.6, -14, -21.6, -21]].map(([a, b, c, d]) => stroke([[a, b], [c, d]], 0.6))],
    inside: [-36, -24, -12, 0, 12, 24, 36].flatMap((x) => [stroke(curve([x - 6, 9], [x, 24], [x + 6, 9]), 1.2), stroke([[x, 16], [x, 26]], 1.1)]) },
  chien: { base: 3, shape: blend(4, oval(0, 2, 38, 37), oval(0, 16, 34, 24)),
    outside: both((k) => blend(2, oval(k * 43, 0, 9, 23, k * -0.16), stroke([[k * 27, -24], [k * 40, -18]], 5))),
    inside: [cut(oval(0, 21, 22, 15), oval(0, 21, 19.6, 12.6)), oval(0, 11, 8, 5.4), stroke([[0, 12], [0, 24]], 1.3), ...both((k) => stroke(curve([0, 23], [k * 7, 30], [k * 19, 23]), 1.3)), grow(polygon([[-4, 26], [4, 26], [4, 38], [-4, 38]]), 1.5)], holes: [stroke([[0, 28], [0, 33]], 0.6)] },
  perceuse: { base: 4, cx: 4, shape: blend(3, grow(polygon([[-30, -21], [38, -21], [42, 12], [-30, 12]]), 4), grow(polygon([[23, 10], [39, 10], [43, 38], [27, 38]]), 3), grow(polygon([[18, 41], [50, 41], [50, 50], [18, 50]]), 3)),
    outside: [grow(polygon([[-46, -10], [-34, -15], [-34, 6], [-46, 1]]), 1.5), stroke([[-46, -4.5], [-63, -4.5]], 2.2), polygon([[-62, -6.7], [-67, -4.5], [-62, -2.3]]), blend(1, disc(20, 21, 3.2), stroke([[20, 21], [25, 17]], 2))],
    holes: [-41.5, -37.5].map((x) => stroke([[x, -9], [x, 0]], 0.7)),
    inside: [...[-26, -20, -14, -8].map((x) => stroke([[x, 5], [x, 15]], 1.1)), stroke([[15, 40], [53, 40]], 1.4), stroke([[20, 23], [46, 23]], 1.2), stroke([[20, 31], [46, 31]], 1.2), stroke([[20, 5], [20, 14]], 1.1)] },
  golf: { base: 1, shape: disc(0, -4, 40),
    outside: [stroke([[0, -42], [0, -65]], 1.5), polygon([[0, -66.5], [23, -59], [0, -51.5]]), grow(polygon([[-13, 34], [13, 34], [7, 42], [-7, 42]]), 1.5)],
    inside: [(x, y) => 2 - y], holes: [[8.4, [-27, -18, -9, 0, 9, 18, 27]], [16, [-22.5, -13.5, 13.5, 22.5]], [16, [-4.5, 4.5]], [23.4, [-18, 18]]].flatMap(([y, xs]) => xs.map((x) => disc(x, y, 2.7))) },
  seringue: { base: 5, shape: grow(polygon([[-32, -15], [32, -15], [32, 15], [-32, 15]]), 3),
    outside: [grow(polygon([[-41, -4], [-34, -9], [-34, 9], [-41, 4]]), 1.5), stroke([[-41, 0], [-66, 0]], 1.8, 0.9), stroke([[35, -23], [35, 23]], 2.4), stroke([[35, 0], [56, 0]], 3.4), stroke([[57, -13], [57, 13]], 2.6)],
    inside: [-28, -21, -14, -7, 0, 7, 14, 21, 28].map((x, i) => stroke([[x, i % 2 ? 11.5 : 5], [x, 18]], 1.1)) },
  toile: { base: 5, hang: true, shape: polygon(thread(48)), free: (x, y) => -15.5 - y,
    outside: CORNERS.filter((a) => a !== 67.5 && a !== 112.5).map((a) => stroke([polar(45, a), polar(54, a)], 1.8, 1.1)),
    inside: [
      ...CORNERS.map((a) => I(stroke([[0, 0], polar(60, a)], 1.05), U((x, y) => y + 16, (x, y) => 6 - y))),
      ...[21, 34].map((d) => I(stroke([...thread(d), thread(d)[0]], 1), U((x, y) => y + 16, (x, y) => 6 - y))),
      stroke([[-60, -17], [60, -17]], 1.3),
    ] },
  // l'intégrale de Gauss sous le nom, à sa demande, à jour dans une plaque pleine ; chaque boucle garde un pont, sinon son milieu tomberait
  integrale: { base: -24, shape: grow(polygon([[-56, -50], [56, -50], [56, 18], [-56, 18]]), 4), inside: [(x, y) => -24 - y], holes: GAUSS },
  microscope: { hang: true, base: 2, shape: grow(polygon([[-42, -14], [42, -14], [42, 18], [-42, 18]]), 5),
    outside: [stroke([[-20, -19], [20, -19]], 2.6), blend(1.5, stroke(curve([14, -20], [36, -38], [4, -54]), 2.8), stroke([[-9, -36], [2, -56]], 4.6), stroke([[-12.6, -29.6], [-9, -36]], 2.6), stroke([[2, -56], [5, -62]], 3), disc(21, -37, 4.4)), stroke([[-24, -25], [20, -25]], 1.5), stroke([[-18, -25], [-18, -19]], 1.6)], holes: [disc(21, -37, 1.6)],
    inside: [0, Math.PI].map((turn) => stroke(Array.from({ length: 97 }, (_, i) => [-48 + i, 11.4 + 6.6 * Math.sin((i * Math.PI) / 12 + turn)]), 1.2)).concat([-42, -30, -18, -6, 6, 18, 30, 42].flatMap((x) => [stroke([[x, 3], [x, 20]], 0.95)])) },
  camion: { base: 6, cx: -17, free: (x) => x - 18.5, shape: grow(polygon([[-54, -26], [20, -26], [20, -13], [38, -13], [48, 3], [51, 5], [51, 17], [-54, 17]]), 3),
    outside: [-37, 33].map((x) => disc(x, 22, 10)), holes: [-37, 33].flatMap((x) => [disc(x, 22, 3.4), ...[0, 72, 144, 216, 288].map((a) => disc(...polar(6.6, a, x, 22), 0.9))]),
    inside: [stroke([[20, -30], [20, 20]], 1.7), stroke([[20, 5], [54, 5]], 1.3), ...[-18, -9, 0, 9].map((x) => stroke([[x + 4, 7], [x - 4, 18]], 1.4))] },
  danseuse: { hang: true, base: 8, shape: oval(0, 2, 49, 20),
    outside: [
      blend(1.5, grow(polygon([[-7, -15], [7, -15], [4.6, -25], [7, -34], [-7, -34], [-4.6, -25]]), 1), stroke([[0, -33], [0, -42]], 2), disc(0, -45, 5), disc(0, -52, 3), ...both((k) => stroke([...curve([k * 6, -33], [k * 33, -34], [k * 22, -52]), ...curve([k * 22, -52], [k * 17, -62], [k * 4, -64]).slice(1)], 2.1, 1.3))),
      stroke(curve([-15, 21], [-24, 34], [-19, 51]), 2.9, 1.1), stroke(curve([17, 20], [34, 33], [58, 22]), 2.9, 1.1)],
    inside: [-36, -27, -18, -9, 0, 9, 18, 27, 36].map((x) => stroke([[x, 9], [x * 1.12, 24]], 1.1)) },
  dinosaure: { hang: true, base: 5, cx: -2, shape: blend(6, oval(-2, 0, 44, 25), stroke(curve([30, -6], [50, -16], [46, -44]), 9, 6.5), oval(51, -46, 12, 7.5, 0.1), stroke(curve([-34, 6], [-56, 14], [-64, -10]), 8, 1.8)),
    outside: [...[-29, -17, -4, 9, 21].map((x, i) => { const y = -25 * Math.sqrt(1 - ((x + 2) / 44) ** 2); return grow(polygon([[x - 5, y + 1], [x + 5, y + 1], [x, y - [7, 10, 12, 10, 7][i]]]), 1) }), ...both((k) => grow(polygon([[k * 25 - 5, 14], [k * 25 + 5, 14], [k * 25 + 5, 33], [k * 25 - 5, 33]]), 1.6))],
    inside: [disc(52, -47, 6.5), ...[-24, -8, 8, 24].map((x) => stroke(curve([x - 8, 6], [x, 19], [x + 8, 6]), 1.1)), ...[-8, 8].map((x) => stroke([[x, 12], [x, 26]], 1.1))], holes: [disc(52, -48, 1.7)] },
  citron: { base: 8, shape: disc(0, 0, 44), inside: [stroke(Array.from({ length: 25 }, (_, i) => polar(10, i * 7.5, 0, 9)), 1), ...[30, 60, 90, 120, 150].map((a) => stroke([polar(10, a, 0, 9), polar(50, a, 0, 9)], 1.1))] },
}
/** Qui a quoi, pour les noms du site : au choix, à changer ici. Sans choix : l'anneau à la demi-tranche de citron. */
const WHO = { Matou: 'perruche', Thibou: 'golf', Flopidou: 'heros', Manou: 'corse', Ellanou: 'papillon', Cyrielou: 'epee', Gregou: 'guitare', Alicianou: 'biberon', Aliçou: 'micro', Jackou: 'couronne', Aurianou: 'tomate', Charlidou: 'baleine', Laurettou: 'loup' }

// ---- noms : lettres en bois, posées sur un trait qui va d'un bord à l'autre de la forme ----
const FRAME = 3.4 // largeur du cadre (mm)
const TAB = 13 // la languette de la fente dépasse d'autant sous la forme (mm)
const TRACK = 0.035 // écart en plus entre deux lettres (em)
const LETTER = 1.9 // trait de lettre au moins (mm)
const raw = readFileSync('C:/Windows/Fonts/segoescb.ttf')
const font = opentype.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
const glyphRings = (glyph) => {
  const [out, S] = [[], font.unitsPerEm]
  let [ring, last] = [[], null]
  for (const c of glyph.path.commands) {
    if (c.type === 'M') ring = [[c.x, c.y]]
    else if (c.type === 'L') ring.push([c.x, c.y])
    else if (c.type === 'Q') ring.push(...curve([last.x, last.y], [c.x1, c.y1], [c.x, c.y], 6).slice(1))
    else if (c.type === 'Z') out.push(ring.map(([x, y]) => [x / S, -y / S]))
    if (c.type !== 'Z') last = c
  }
  return out
}
/** Distance à une lettre : pleine là où ses contours tournent autour du point. */
const letter = (rings) => {
  const all = rings.flat()
  const box = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))]
  return (x, y) => {
    const far = Math.hypot(Math.max(box[0] - x, x - box[1], 0), Math.max(box[2] - y, y - box[3], 0))
    if (far > 4) return far
    let [d, turns] = [Infinity, 0]
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [[ax, ay], [bx, by]] = [r[j], r[i]]
      d = Math.min(d, segment(x, y, ax, ay, bx, by)[0])
      const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay)
      if (ay <= y && by > y && side > 0) turns++
      if (ay > y && by <= y && side < 0) turns--
    }
    return turns ? -d : d
  }
}
/** Pieds des points et des accents ; note dans `dots` les points à ne pas dessiner tels quels. */
const feetOf = (letters, s, hang) => {
  // un point sur un i ne tient à rien : un petit pied le relie au contour le plus proche de sa lettre
  return letters.flatMap((rings) => {
    const boxes = rings.map((r) => ({ r, lo: Math.min(...r.map((p) => p[1])), hi: Math.max(...r.map((p) => p[1])) }))
    const main = boxes.reduce((a, b) => (b.hi - b.lo > a.hi - a.lo ? b : a))
    rings.dots = boxes.filter((b) => b !== main && b.hi < main.lo).map((b) => b.r)
    return boxes.filter((b) => b !== main && (b.hi < main.lo || b.hi > main.hi + 0.5)).map(({ r }) => {
      const c = r.reduce((a, p) => [a[0] + p[0] / r.length, a[1] + p[1] / r.length], [0, 0])
      const near = main.r.reduce((a, p) => (Math.hypot(p[0] - c[0], p[1] - c[1]) < Math.hypot(a[0] - c[0], a[1] - c[1]) ? p : a))
      const l = Math.hypot(near[0] - c[0], near[1] - c[1]) || 1
      const foot = stroke([c, [near[0] + ((near[0] - c[0]) / l) * 1.2, near[1] + ((near[1] - c[1]) / l) * 1.2]], 1)
      if (c[1] > near[1]) return foot // cédille
      // `hang` : le point pend au bois du dessus, détaché du i, à sa demande
      if (hang) { const top = hang(c[0]); const y = Math.max(top + 1.7, c[1] - 0.6); return U(disc(c[0], y, 1.9), stroke([[c[0], top - 1], [c[0], y]], 1)) }
      // point plus gros et plus haut que celui de la police : la lettre se lit encore « i » avec son pied
      const up = [c[0], c[1] - 1.3]
      return U(stroke([up, [near[0], near[1] + 1.2]], 1), disc(...up, Math.max(1.75, 0.075 * s)))
    })
  })
}
const lettersOf = (letters, fat) => grow(U(...letters.map((rings) => letter(rings.filter((r) => !rings.dots.includes(r))))), fat)
const nameTag = (name, kind = 'citron') => {
  const glyphs = font.stringToGlyphs(name)
  let pen = 0
  const placed = glyphs.map((g, i) => { const at = pen; pen += TRACK + (g.advanceWidth + (glyphs[i + 1] ? font.getKerningValue(g, glyphs[i + 1]) : 0)) / font.unitsPerEm; return glyphRings(g).map((r) => r.map(([x, y]) => [x + at, y])) })
  const flat = placed.flat(2)
  const mid = (Math.min(...flat.map((p) => p[0])) + Math.max(...flat.map((p) => p[0]))) / 2
  const { shape, base, cx = 0, free = () => -99, inside = [], outside = [], holes = [], hang } = SHAPES[kind]
  // la plus grande taille qui tient dans la forme ; les noms longs sont un peu étirés en hauteur
  const some = flat.filter((_, i) => i % 3 === 0)
  const fits = (s, tall) => some.every(([x, y]) => { const [px, py] = [(x - mid) * s + cx, y * s * tall + base]; return py > base || Math.max(shape(px, py) + FRAME, free(px, py)) < -1.4 })
  let best = { size: 0 }
  for (const tall of [1, 1.1, 1.2, 1.3, 1.4]) {
    let [lo, hi] = [4, 30 / tall]
    for (let k = 0; k < 14; k++) { const s = (lo + hi) / 2; if (fits(s, tall)) lo = s; else hi = s }
    const size = lo * (1 + 0.45 * (tall - 1))
    if (size > best.size) best = { size, s: lo, tall }
  }
  const { s, tall } = best
  const put = ([x, y]) => [(x - mid) * s + cx, y * s * tall + base]
  const fat = Math.max(0.35, (LETTER - 0.088 * s) / 2)
  const letters = placed.map((rings) => rings.map((r) => r.map(put))).filter((r) => r.length)
  const feet = feetOf(letters, s, hang && ((x) => { let y = base; while (Math.max(shape(x, y) + FRAME, free(x, y)) < 0) y -= 0.1; return y }))
  const line = I(stroke([[-70, base + 1.1], [70, base + 1.1]], 1.45), grow(shape, -1), (x, y) => free(x, y) - 2)
  // la cédille de la police ne tient que par un fil : un pied du trait jusqu'à elle
  if (name.includes('ç')) {
    const low = placed[[...name].indexOf('ç')].flat().map(put).filter(([, y]) => y > base + 1.5)
    const x = low.reduce((n, p) => n + p[0], 0) / low.length
    feet.push(stroke([[x, base + 1], [x, (base + Math.max(...low.map((p) => p[1]))) / 2 + 0.8]], 1))
  }
  const text = blend(0.8, lettersOf(letters, fat), line, ...(feet.length ? feet : []))
  let bottom = 70
  while (shape(0, bottom) > 0) bottom -= 0.1
  const frame = I(shape, (x, y) => -shape(x, y) - FRAME)
  const inner = I(blend(1.5, text, ...(typeof inside === 'function' ? inside() : inside)), grow(shape, -0.5))
  return { shape: cut(blend(1.2, frame, inner, ...outside, tab(0, bottom - 3, bottom + TAB, 8)), ...holes, slot(0, bottom + TAB)), size: s, tall, bottom: bottom + TAB }
}

// ---- de la distance au contour ----
const area = (r) => r.reduce((n, p, i) => { const q = r[(i + 1) % r.length]; return n + p[0] * q[1] - q[0] * p[1] }, 0) / 2
const simplify = (pts, tol) => {
  if (pts.length < 3) return pts
  let [far, at] = [0, 0]
  for (let i = 1; i < pts.length - 1; i++) { const [d] = segment(...pts[i], ...pts[0], ...pts[pts.length - 1]); if (d > far) [far, at] = [d, i] }
  return far <= tol ? [pts[0], pts[pts.length - 1]] : [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)]
}
/** Distances sur une grille. Par carreaux de 8 cases : loin de `level`, une seule mesure suffit pour tout le carreau. */
const sample = (f, half, step = STEP, level = 0) => {
  const n = Math.ceil((2 * half) / step) + 1
  const v = new Float64Array(n * n)
  const side = 8
  for (let q = 0; q < n; q += side) for (let p = 0; p < n; p += side) {
    const middle = f(-half + (p + side / 2) * step, -half + (q + side / 2) * step)
    const plain = Math.abs(middle - level) > side * step
    for (let j = q; j < Math.min(n, q + side); j++) for (let i = p; i < Math.min(n, p + side); i++) { const d = plain ? middle : f(-half + i * step, -half + j * step); v[j * n + i] = Math.abs(d) < 1e-7 ? 1e-7 : d }
  }
  return { n, v }
}
/** Suit la ligne zéro, case par case. */
const trace = ({ n, v }, half) => {
  const next = new Map()
  const at = new Map()
  const point = (a, b) => { const key = a < b ? a * n * n + b : b * n * n + a; if (!at.has(key)) { const t = v[a] / (v[a] - v[b]); const [ax, ay, bx, by] = [a % n, Math.floor(a / n), b % n, Math.floor(b / n)]; at.set(key, [-half + (ax + t * (bx - ax)) * STEP, -half + (ay + t * (by - ay)) * STEP]) } return key }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const c = [j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i]
    const inside = c.map((k) => v[k] < 0)
    const [ins, outs] = [[], []]
    for (let k = 0; k < 4; k++) if (inside[k] !== inside[(k + 1) % 4]) (inside[k] ? outs : ins).push([k, point(c[k], c[(k + 1) % 4])])
    if (ins.length === 1) next.set(outs[0][1], ins[0][1])
    // deux coins opposés : les séparer, chacun son contour
    if (ins.length === 2) for (const [k, key] of outs) next.set(key, ins.find(([m]) => m === (k + 3) % 4)[1])
  }
  const rings = []
  while (next.size) { const [start] = next.keys(); const ring = []; let k = start; while (next.has(k)) { ring.push(at.get(k)); const to = next.get(k); next.delete(k); k = to } rings.push(ring) }
  return rings
}
/** Morceaux de bois encore d'un seul tenant une fois `NECK / 2` enlevé le long des contours : plus d'un, et un col est trop fin. */
const pieces = (rings, { n: fine, v }, half) => {
  const step = 2 * STEP
  const n = Math.floor((fine - 1) / 2) + 1
  const solid = Uint8Array.from({ length: n * n }, (_, k) => (v[2 * Math.floor(k / n) * fine + 2 * (k % n)] < 0 ? 1 : 0))
  const cell = (x) => Math.round((x + half) / step)
  const reach = Math.ceil(NECK / 2 / step)
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [[ax, ay], [bx, by]] = [r[j], r[i]]
    for (let q = cell(Math.min(ay, by)) - reach; q <= cell(Math.max(ay, by)) + reach; q++) for (let p = cell(Math.min(ax, bx)) - reach; p <= cell(Math.max(ax, bx)) + reach; p++) if (solid[q * n + p] && segment(-half + p * step, -half + q * step, ax, ay, bx, by)[0] < NECK / 2) solid[q * n + p] = 0
  }
  const sizes = []
  for (let s = 0; s < solid.length; s++) if (solid[s]) {
    let [count, last] = [0, s]
    const stack = [s]
    solid[s] = 0
    while (stack.length) { last = stack.pop(); count++; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = last + dy * n + dx; if (solid[k]) { solid[k] = 0; stack.push(k) } } }
    sizes.push([count * step * step, [last % n, Math.floor(last / n)].map((c) => Math.round(-half + c * step))])
  }
  return sizes.sort((a, b) => b[0] - a[0])
}

/** Vrai si deux traits se croisent. */
const crossed = (rings) => {
  const segs = rings.flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]])).sort((p, q) => Math.min(p[0][0], p[1][0]) - Math.min(q[0][0], q[1][0]))
  const side = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  return segs.some(([a, b], i) => { const end = Math.max(a[0], b[0]); for (let j = i + 1; j < segs.length && Math.min(segs[j][0][0], segs[j][1][0]) <= end; j++) { const [c, d] = segs[j]; if (side(c, d, a) * side(c, d, b) < -1e-6 && side(a, b, c) * side(a, b, d) < -1e-6) return true } return false })
}
/** Un petit biais entre deux traits droits serait pris par `npm run check` pour un cran penché : un point au milieu, décalé de 0,02 mm, le courbe. */
const bend = (r) => r.flatMap((a, i) => {
  const [before, b, after] = [r[(i + r.length - 1) % r.length], r[(i + 1) % r.length], r[(i + 2) % r.length]]
  const straight = (p, q) => Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  if (straight(a, b) || Math.min(Math.abs(dx), Math.abs(dy)) >= 1 || !straight(before, a) || !straight(b, after)) return [a]
  const l = Math.hypot(dx, dy)
  return [a, [(a[0] + b[0]) / 2 - (dy / l) * 0.02, (a[1] + b[1]) / 2 + (dx / l) * 0.02].map((v) => Math.round(v * 1000) / 1000)]
})

let failed = 0
const build = (label, shape, half = 60) => {
    const grid = sample(shape, half)
  const raw = trace(grid, half).filter((r) => Math.abs(area(r)) > 1.5)
  const light = (tol) => raw.map((r) => {
    // coupé en deux aux points les plus loin, pour que la fermeture ne soit pas un coin forcé
    const far = r.reduce((b, p, i) => (Math.hypot(p[0] - r[0][0], p[1] - r[0][1]) > Math.hypot(r[b][0] - r[0][0], r[b][1] - r[0][1]) ? i : b), 0)
    const pts = [...simplify(r.slice(0, far + 1), tol).slice(0, -1), ...simplify([...r.slice(far), r[0]], tol).slice(0, -1)].map((p) => p.map((v) => Math.round(v * 1000) / 1000))
    return bend(pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.06 }))
  }).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))
  // deux bords très proches peuvent se croiser une fois allégés : allégés moins, alors
  let rings
  for (const tol of [0.025, 0.012, 0.005]) { rings = light(tol); if (!crossed(rings)) break }
  const [outer, ...holes] = rings
  const islands = rings.filter((r) => Math.sign(area(r)) === Math.sign(area(outer)))
  const parts = pieces(rings, grid, half).filter(([a]) => a > 0.6)
  if (islands.length !== 1) { failed++; console.log(`ECHEC ${label} : ${islands.length - 1} morceau(x) qui ne tiennent à rien, en ${islands.slice(1).map((r) => r[0].map(Math.round))}`) }
  if (parts.length !== 1) { failed++; console.log(`ECHEC ${label} : bois de moins de ${NECK} mm vers ${parts.slice(1).map(([a, w]) => `${w} (${a.toFixed(1)} mm²)`).join(' ; ')}`) }
  return { outer, holes }
}
const PEOPLE = [...NAMES.map((name) => [name, WHO[name]]), ...(option('noms') ? [] : MORE)]
const jobs = [
  ...DECOS.map(([id, category, shape, bottom]) => () => ({ id, category, bottom, ...build(category, shape) })),
  ...PEOPLE.map(([name, kind]) => () => { const { shape, size, tall, bottom } = nameTag(name, kind); console.log(`${name} : lettres de ${size.toFixed(1)} mm, étirées × ${tall}`); return { id: 'NO', category: 'Prénom', name, kind, bottom, ...build(`${name} (${kind ?? 'citron'})`, shape, 69) } }),
]
// Le calcul est long : partagé entre plusieurs processus légers, chacun prend une pièce sur `THREADS`.
const THREADS = 6
if (!isMainThread) {
  parentPort.postMessage({ made: jobs.flatMap((job, i) => (i % THREADS === workerData ? [[i, job()]] : [])), failed })
  parentPort.close()
}
const made = !isMainThread ? [] : (await Promise.all(Array.from({ length: THREADS }, (_, k) => new Promise((done, fail) => { const w = new Worker(new URL(import.meta.url), { workerData: k, argv: process.argv.slice(2) }); w.once('message', (m) => { failed += m.failed; done(m.made) }); w.once('error', fail) })))).flat().sort((a, b) => a[0] - b[0]).map(([, m]) => m)
if (failed) process.exitCode = 1
if (isMainThread) await assemble()

async function assemble() {

// ---- vue 3D : à plat sur la grille, en trois lignes, à sa demande : noms en « ou », mêmes personnes sans « ou » dessous, puis les pièces sans nom ----
const round3 = (v) => Math.round(v * 1000) / 1000
/** Une colonne par personne : [nom en « ou », forme de sa pièce sans « ou »]. Une case vide : la pièce manque. */
const COLUMNS = [
  ['Matou', 'cigarette'], ['Laurettou', 'seringue'], ['Thibou', 'oisillon'], ['Flopidou', 'perceuse'], ['Manou', 'chien'], ['Ellanou', 'licorne'], ['Cyrielou', 'toile'],
  ['Gregou', 'integrale'], ['Aliçou', 'microscope'], ['Alicianou'], ['Jackou', 'camion'], ['Aurianou', 'danseuse'], ['Charlidou', 'dinosaure'],
]
const [WIDE, DEEP] = [132, 140]
/** Milieu d'une pièce à plat : colonne `i` sur `n`, ligne `row`. */
const spot = (i, n, row) => [round3((i - (n - 1) / 2) * ((WIDE * COLUMNS.length) / n)), T / 2, (row - 1) * DEEP]
const LOOSE = DECOS.length + 4 // les décorations, l'anneau et les trois plaques
const panels = made.map(({ id, category, name, kind, outer, holes }, i) => {
  const [left, top] = [Math.min(...outer.map((p) => p[0])), Math.min(...outer.map((p) => p[1]))]
  const move = (r) => r.map(([a, b]) => [round3(a - left), round3(b - top)])
  const col = COLUMNS.findIndex(([ou, short]) => (name?.endsWith('ou') ? ou === name : short === kind))
  if (name && col < 0) throw new Error(`${name} (${kind}) : à placer dans COLUMNS`)
  return { id, category, thickness: T, outer: move(outer), holes: holes.map(move), position: name ? spot(col, COLUMNS.length, name.endsWith('ou') ? 0 : 1) : spot(i, LOOSE, 2), rotation: [-90, 0, 0], snugDepths: [] }
})

// ---- plaques en bois plein, le noir est brûlé, à sa demande ----
// Brûlage serré comme les numéros du livre de l'Avent v2 : 0,092 mm entre deux passages du laser, leur plus petit écart, mais partout (eux laissent 0,139 mm une fois sur deux).
// Une ligne `rules` de 0,092 mm est suivie des deux côtés : deux passages, d'où un pas du double. Toutes dans le même sens, jamais croisées, à sa demande : brûlé deux fois, le bois est moche.
const BURN = { wide: 0.092, step: 0.184 }
const PLATE = { side: 100, corner: 8, qr: 72, module: 2.1, top: 8, text: 8 }
/** Remplit de lignes l'union de `shapes` ; une forme : des contours, les creux compris. */
const burn = (shapes) => {
  const edges = shapes.map((rings) => rings.flatMap((ring) => ring.map((p, i) => [...p, ...ring[(i + 1) % ring.length]])))
  const all = edges.flat().map((e) => e[1])
  const [low, high] = [all.reduce((a, b) => Math.min(a, b)), all.reduce((a, b) => Math.max(a, b))]
  const lines = []
  for (let n = 0, y = low + BURN.wide / 2; y < high; n++, y += BURN.step) {
    const spans = edges.flatMap((list) => { const xs = list.flatMap(([ax, ay, bx, by]) => (ay > y !== by > y ? [ax + ((y - ay) * (bx - ax)) / (by - ay)] : [])).sort((a, b) => a - b); return Array.from({ length: xs.length / 2 }, (_, i) => [xs[2 * i], xs[2 * i + 1]]) }).sort((a, b) => a[0] - b[0])
    const joined = []
    for (const [a, b] of spans) { const last = joined.at(-1); if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b); else joined.push([a, b]) }
    const row = joined.filter(([a, b]) => b - a > 2 * BURN.wide).map(([a, b]) => [a + BURN.wide / 2, b - BURN.wide / 2])
    // une ligne sur deux dans l'autre sens : moins de trajets à vide
    for (const [a, b] of n % 2 ? row.reverse().map(([a, b]) => [b, a]) : row) lines.push([round3(a), round3(y), round3(b), round3(y), BURN.wide, 1])
  }
  return lines
}
const addPlate = (id, category, place, shapes) => {
  const { side, corner } = PLATE
  const outer = [[side - corner, corner, -90], [side - corner, side - corner, 0], [corner, side - corner, 90], [corner, corner, 180]].flatMap(([x, y, a]) => Array.from({ length: 9 }, (_, i) => polar(corner, a + i * 11.25, x, y).map(round3)))
  const rules = burn(shapes)
  panels.push({ id, category, thickness: T, outer, holes: [], rules, position: spot(place, LOOSE, 2), rotation: [-90, 0, 0], snugDepths: [] })
  console.log(`${category} : ${rules.length} lignes brûlées`)
}
const arialFile = readFileSync('C:/Windows/Fonts/arial.ttf')
const arial = opentype.parse(arialFile.buffer.slice(arialFile.byteOffset, arialFile.byteOffset + arialFile.length))
/** Texte centré, en contours : [x, y] en mm. */
const textRings = (text, middle, line, h) => {
  const k = (h / 0.716) / arial.unitsPerEm
  let pen = 0
  const rings = arial.stringToGlyphs(text).flatMap((g) => { const at = pen; pen += g.advanceWidth; let [ring, last] = [[], null]; const out = []; for (const c of g.path.commands) { if (c.type === 'M') ring = [[c.x, c.y]]; else if (c.type === 'L') ring.push([c.x, c.y]); else if (c.type === 'Q') ring.push(...curve([last.x, last.y], [c.x1, c.y1], [c.x, c.y], 8).slice(1)); else if (c.type === 'Z') out.push(ring); if (c.type !== 'Z') last = c } return out.map((r) => r.map(([x, y]) => [x + at, y])) })
  return rings.map((r) => r.map(([x, y]) => [middle + (x - pen / 2) * k, line - y * k]))
}
const { encode } = await import('file:///C:/projet/cocktail/node_modules/uqr/dist/index.mjs')
const ORDER = option('page', 'https://mathieujullien77190.github.io/cocktail/commande.html')
// Réseau et mot de passe : { ssid, password }, dans un fichier à part.
const WIFI = JSON.parse(readFileSync('scripts/models/cocktails.wifi.json', 'utf8'))
for (const [k, [text, url]] of [['commander', ORDER], [`wifi : ${WIFI.password}`, `WIFI:T:WPA;S:${WIFI.ssid};P:${WIFI.password};;`]].entries()) {
  const { data, size } = encode(url, { ecc: 'M', border: 0 })
  const m = Math.min(PLATE.module, PLATE.qr / size)
  const [left, top] = [(PLATE.side - size * m) / 2, PLATE.top]
  const code = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [[[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => [left + (x + a) * m, top + (y + b) * m])] : [])))
  addPlate('QR', 'Plaque QR', LOOSE - 2 + k, [...code.map((ring) => [ring]), textRings(text, PLATE.side / 2, top + size * m + 5 + PLATE.text, PLATE.text)])
}
// ---- plaque qui explique l'intégrale de Gauss : un schéma et le résultat, sans phrase, à sa demande ----
/** Trait de largeur `w` le long de `pts`. */
const line = (pts, w) => { const side = (k) => pts.map(([x, y], i) => { const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [x - (k * w * (b[1] - a[1])) / l / 2, y + (k * w * (b[0] - a[0])) / l / 2] }); return [[...side(1), ...side(-1).reverse()]] }
const range = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)
const xsOf = (rings) => rings.flat().map((p) => p[0])
/** Morceaux de texte à la suite, [texte, hauteur, décalage en y], centrés sur `middle`. */
const row = (middle, base, parts, gap = 0.9) => {
  let pen = 0
  const placed = parts.map(([text, h, up = 0]) => { const rings = textRings(text, 0, base + up, h); const [a, b] = [Math.min(...xsOf(rings)), Math.max(...xsOf(rings))]; const at = pen - a; pen += b - a + gap; return rings.map((r) => r.map(([x, y]) => [x + at, y])) })
  return placed.map((rings) => rings.map((r) => r.map(([x, y]) => [x + middle - (pen - gap) / 2, y])))
}
const gauss = () => {
  const [unit, tall, floor] = [7.4, 23, 64]
  const bell = (cx, y0, half) => range(-half, half, 60).map((x) => [cx + x * unit, y0 - tall * Math.exp(-x * x)])
  const word = (text, x, y, h) => textRings(text, x, y, h)
  const formula = row(50, 28, [['∫', 9, 0.6], ['e', 8], ['−x²', 4, -5], ['dx', 8], ['=', 8], ['√', 8], ['π', 8]], 1.3)
  const [sum, , , , , root, pi] = formula
  const roof = Math.min(...root.flat().map((p) => p[1]))
  const right = Math.max(...xsOf(sum))
  const [hill, foot] = [74, 60]
  return [
    word('Intégrale de Gauss', 50, 13, 5),
    ...formula, line([[Math.max(...xsOf(root)) - 0.4, roof + 0.35], [Math.max(...xsOf(pi)) + 0.6, roof + 0.35]], 0.7),
    word('+∞', right + 3.8, 19.4, 2.8), word('−∞', right + 0.6, 34.4, 2.8),
    // la cloche, et sa surface en bandes
    line(bell(26, floor, 2.4), 0.8), line([[6, floor], [46, floor]], 0.6),
    ...range(-1.9, 1.9, 19).map((x) => line([[26 + x * unit, floor], [26 + x * unit, floor - tall * Math.exp(-x * x)]], 0.4)),
    word('surface', 26, 71.5, 3),
    // au carré : une colline ronde, coupée en tranches
    line([[41, 50], [57, 50]], 0.7), line([[54.6, 48], [57, 50], [54.6, 52]], 0.7), word('au carré', 49, 46.5, 2.8),
    line(bell(hill, foot, 2.1), 0.8),
    ...[0.012, 0.1, 0.25, 0.45, 0.67, 0.87].map((z) => { const r = Math.sqrt(-Math.log(z)) * unit; return line(range(0, 180, 40).map((a) => [hill + r * Math.cos((a * Math.PI) / 180), foot - tall * z + 0.27 * r * Math.sin((a * Math.PI) / 180)]), 0.5) }),
    word('volume = π', hill, 71.5, 3),
    word('surface = √π ≈ 1,772', 50, 88, 5.8),
  ]
}
addPlate('GA', 'Plaque Gauss', LOOSE - 4, gauss())
// un anneau de 57 mm, trou de 48, à sa demande
const circle = (r, c) => Array.from({ length: 96 }, (_, i) => polar(r, i * 3.75, c, c).map(round3))
panels.push({ id: 'RD', category: 'Anneau', thickness: T, outer: circle(28.5, 28.5), holes: [circle(24, 28.5)], position: spot(LOOSE - 3, LOOSE, 2), rotation: [-90, 0, 0], snugDepths: [] })
// Tout couleur bois, à sa demande : il n'a pas de planches de couleurs différentes.
const colors = Object.fromEntries([...new Set(panels.map((p) => p.category))].map((c) => [c, '#d9b27c']))
writeFileSync('models/cocktails.model.json', JSON.stringify({ format: 'cnc-model', version: 1, id: 'cocktails', name: 'Cocktails', description: 'Décorations à poser sur le bord des verres, une forme par invité avec son nom découpé, deux plaques à scanner et une sur l’intégrale de Gauss.', colors, panels }))
console.log(`${DECOS.length} décorations, ${PEOPLE.length} noms, ${made.reduce((n, m) => n + [m.outer, ...m.holes].flat().length, 0)} points`)
}
