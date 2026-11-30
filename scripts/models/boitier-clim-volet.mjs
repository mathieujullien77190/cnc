// Boîtier clim volet : boîte fermée de 147 (x) × 50 (z) × 50 (y, hauteur) mm, contreplaqué 3 mm, tout en crans.
// Dessus et dessous : plaques 147 × 50 à encoches ; façade et fond : 147 × 44 à languettes (dessus/dessous) et encoches (côtés) ; côtés : 44 × 44 à languettes partout.
// node scripts/models/boitier-clim-volet.mjs  →  models/boitier-clim-volet.model.json
import { writeFileSync } from 'node:fs'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { plateOutline, windowsFor, circle, rect } = await server.ssrLoadModule('/src/models/helpers.ts')
const { markSize } = await server.ssrLoadModule('/src/core/marking.ts')

const t = 3
const C1 = 50, C2 = 20, C3 = 65 // largeurs utiles des trois compartiments
const W = 4 * t + C1 + C2 + C3 // 147 : deux parois + deux cloisons + les compartiments
const D = 50, H = 50
const BH = H - 2 * t // hauteur du corps des parois : 44

// cloisons : compartiment de 50, puis de 20, puis de 65
const DIV_H = 20 // hauteur des cloisons (corps) : posées sur le dessous, dessus libre et sans crans
const DIV_U = [t + C1, t + C1 + t + C2] // position u (depuis le bord gauche) de chaque cloison
const plateTop = plateOutline(W, D, { top: { d: -t }, bottom: { d: -t }, left: { d: -t, a: t, b: D - t }, right: { d: -t, a: t, b: D - t } })
// grille sous le bloc E, sur le dessous (B-01) : mêmes fentes que la plaque E-01 (2 mm de large, une tous les 4 mm), alignées avec elles (le bloc est tourné de 180°),
// mais sur tout le grand compartiment (65 de large), à 4 mm des parois
const U3 = DIV_U[1] + t + C3 / 2 // centre du grand compartiment (u)
const grid = []
for (let k = 0; ; k++) {
  const u0 = U3 + 32.5 - 4 - 4 * k - 2 // fente de E-01 de gauche à droite : x = 4 + 4k (la première et la dernière de E-01 sont supprimées, le reseau continue)
  if (u0 < DIV_U[1] + t + 4) break
  if (u0 + 2 <= DIV_U[1] + t + C3 - 4) grid.push(rect(u0, t + 4, 2, D - 2 * t - 8))
}
const plate = {
  outer: plateOutline(W, D, { top: { d: -t }, bottom: { d: -t }, left: { d: -t, a: t, b: D - t }, right: { d: -t, a: t, b: D - t } }),
  holes: [...DIV_U.flatMap((u) => windowsFor(D - 2 * t, t, u, false, 0, D - 2 * t, t)), ...grid],
}
const frontBack = {
  outer: plateOutline(W, BH, { top: { d: t }, bottom: { d: t }, left: { d: -t }, right: { d: -t } }),
  holes: DIV_U.flatMap((u) => windowsFor(DIV_H, t, u, false, 0, DIV_H, BH - DIV_H)), // à la hauteur des languettes de côté des cloisons
}
// deux trous de 3 mm de rayon, l'un au-dessus de l'autre, au milieu du compartiment de gauche (50 de large), à 12 mm du dessous de la boîte (9 mm au-dessus du sol intérieur) (épaisseur du fond comprise), dans la façade
const HOLE_R = 3
const HOLE_GAP = 1 // écart entre les deux trous (bord à bord)
const frontHoles = [circle(t + C1 / 2, BH - (12 - t), HOLE_R), circle(t + C1 / 2, BH - (12 - t) - 2 * HOLE_R - HOLE_GAP, HOLE_R)] // le second est juste au-dessus
// trou de 9 mm de diamètre au milieu du petit compartiment (20), à la même hauteur que le premier trou
const miniHole = circle(DIV_U[0] + t + C2 / 2, BH - (12 - t), 4.5)
// ouverture dans le côté droit seulement (celui du grand compartiment), de la taille du trou du bloc E (la coupure de ses 3 cadres : 14 mm de large sur 9 mm de haut),
// en face de lui : au milieu de la profondeur, de 6 à 15 mm au-dessus du sol intérieur (les cadres sont posés de 9 à 18 mm du dessous de la boîte)
const sideSquare = rect((D - 2 * t) / 2 - 7, BH - (18 - t), 14, 9)
const divider = plateOutline(D - 2 * t, DIV_H, { bottom: { d: t }, left: { d: t }, right: { d: t } })
const side = plateOutline(D - 2 * t, BH, { top: { d: t }, bottom: { d: t }, left: { d: t }, right: { d: t } })

// bloc E de boite-volets-nice (support carte) : plaque pleine 65 × 39 à fentes, trois cadres identiques, quatre planches de 7 × 39 ; empilé sur le sol du grand compartiment
const EX = DIV_U[1] + t + C3 / 2 - W / 2 // centre du grand compartiment (x)
const slats = []
for (let x = 4; x + 2 <= 65 - 4; x += 4) slats.push(rect(x, 4, 2, 39 - 8))
slats.pop()
slats.shift()
const frameE = [[0, 0], [65, 0], [65, 39], [0, 39], [0, 26.5], [5, 26.5], [5, 34], [60, 34], [60, 5], [5, 5], [5, 12.5], [0, 12.5]]
const eP = (outer, k, dx = 0, holes) => ({ id: 'E', category: 'Support carte', thickness: t, outer, ...(holes ? { holes } : {}), position: [EX + dx, t + k * t + t / 2, 0], rotation: [-90, 0, 180] })
const blockE = [
  eP(rect(0, 0, 65, 39), 1, 0, slats),
  eP(frameE, 2), eP(frameE, 3), eP(frameE, 4),
  eP(rect(0, 0, 7, 39), 0, 65 / 2 - 7 / 2), eP(rect(0, 0, 7, 39), 0, -65 / 2 + 7 / 2),
  eP(rect(0, 0, 7, 39), 5, 65 / 2 - 7 / 2), eP(rect(0, 0, 7, 39), 5, -65 / 2 + 7 / 2),
]

// texte gravé sur le dessus (B-02), centré, lisible depuis le dessus
const NOTE = 'Pièce non collée'
const NOTE_H = 8
const noteW = markSize(NOTE, NOTE_H, 'arial-line')
const noteLabel = { text: NOTE, x: Math.round(((W - (typeof noteW === 'number' ? noteW : noteW.w ?? noteW[0])) / 2) * 10) / 10, y: (D - NOTE_H) / 2, h: NOTE_H, font: 'arial-line' }

const panels = [
  { id: 'B', category: 'Boîtier', thickness: t, outer: plate.outer, holes: plate.holes, position: [0, t / 2, 0], rotation: [-90, 0, 0] },
  { id: 'B', category: 'Boîtier', thickness: t, outer: plateTop, holes: [], labels: [noteLabel], position: [0, H - t / 2, 0], rotation: [-90, 0, 0] },
  { id: 'B', category: 'Boîtier', thickness: t, outer: frontBack.outer, holes: [...frontBack.holes, ...frontHoles, miniHole], position: [0, H / 2, D / 2 - t / 2] },
  { id: 'B', category: 'Boîtier', thickness: t, outer: frontBack.outer, holes: frontBack.holes, position: [0, H / 2, -D / 2 + t / 2] },
  { id: 'B', category: 'Boîtier', thickness: t, outer: side, holes: [sideSquare], position: [W / 2 - t / 2, H / 2, 0], rotation: [0, -90, 0] },
  { id: 'B', category: 'Boîtier', thickness: t, outer: side, holes: [], position: [-W / 2 + t / 2, H / 2, 0], rotation: [0, -90, 0] },
  ...DIV_U.map((u) => ({ id: 'B', category: 'Boîtier', thickness: t, outer: divider, holes: [], position: [u + t / 2 - W / 2, (DIV_H + t) / 2, 0], rotation: [0, -90, 0] })),
  ...blockE,
]
writeFileSync('models/boitier-clim-volet.model.json', JSON.stringify({ format: 'cnc-model', version: 1, id: 'boitier-clim-volet', name: 'Boîtier clim volet', description: 'Boîte fermée de 147 × 50 × 50 mm en contreplaqué 3 mm, assemblée par crans, avec deux cloisons de 20 mm de haut : compartiments de 50 et de 20 mm côte à côte, puis de 65 mm (avec le bloc E, support carte, de volet nice).', panels }, null, 1))
await server.close()
