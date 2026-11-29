// Génère models/mangeoire-pinson.model.json : node scripts/models/pinson.mjs
// Plateau carré de 28 cm, rebord à double épaisseur : cadre intérieur cranté, cadre extérieur en bandes droites collées.
import { createServer } from 'vite'
import { writeFileSync } from 'node:fs'
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { plateOutline, fingerSpans, rect, circle } = await server.ssrLoadModule('/src/models/helpers.ts')
const t = 3
const L = 280 // hors tout
const RIM_H = 30, RIM_BELOW = 6 // rebord : 6 sous le plateau (la planche du dessous y loge), 21 au-dessus
const BODY = L - 4 * t // plateau 268 : languettes d'une épaisseur dans le cadre intérieur
const vWin = RIM_H - RIM_BELOW - t
const yRim = -RIM_BELOW + RIM_H / 2
const win = (len, off) => fingerSpans(len).map(({ u0, u1 }) => rect(off + u0, vWin, u1 - u0, t))

// support du tasseau : boîte de 56 x 56 sous la planche du dessous (crantée dans PB), avec une planche de 5 cm percée d'un trou rond de 3 cm
const IN = 50, OUTB = IN + 2 * t, HB = 57, BOARD_FROM = 3
const PBS = L - 4 * t, C = PBS / 2
const spA = fingerSpans(IN), spB = fingerSpans(OUTB)
const pbWins = []
for (const sg of [1, -1]) {
  const a0 = sg > 0 ? C + IN / 2 : C - IN / 2 - t // parois avant / arrière (z)
  const b0 = sg > 0 ? C + IN / 2 : C - IN / 2 - t // parois des côtés (x)
  for (const { u0, u1 } of spA) pbWins.push(rect(C - IN / 2 + u0, a0, u1 - u0, t))
  for (const { u0, u1 } of spB) pbWins.push(rect(b0, C - OUTB / 2 + u0, t, u1 - u0))
}
// 9 trous de 1 mm en grille 3 x 3 (pas de 90 mm, mêmes positions dans P et PB, ils se superposent)
const DRAIN_D = 1
const drains = [-90, 0, 90].flatMap((dx) => [-90, 0, 90].map((dy) => circle(C + dx, C + dy, DRAIN_D / 2, 12)))
const panels = []
const plate = plateOutline(BODY, BODY, { top: { d: t }, right: { d: t }, bottom: { d: t }, left: { d: t } }) // languettes dans le cadre intérieur seulement
panels.push({ id: 'P', category: 'Plateau', thickness: t, outer: plate, holes: drains, position: [0, t / 2, 0], rotation: [-90, 0, 0] })
// planche du dessous : carrée, sans crans, collée dans le rebord
// planche du dessous : trou central de 37,7 mm (comme PA-04), donc plus de trou de 1 mm au centre
panels.push({ id: 'P', category: 'Plateau', thickness: t, outer: rect(0, 0, PBS, PBS), holes: [...pbWins, ...drains.filter((_, i) => i !== 4), circle(C, C, 18.85)], position: [0, -t / 2, 0], rotation: [-90, 0, 0] })

// cadre extérieur : 4 bandes droites collées (avant/arrière 280, côtés 274), sans crans ni fenêtres
for (const s of [1, -1]) {
  panels.push({ id: 'R', category: 'Rebord', thickness: t, outer: rect(0, 0, L, RIM_H), holes: [], position: [0, yRim, s * (L / 2 - t / 2)], rotation: [0, s > 0 ? 0 : 180, 0] })
  panels.push({ id: 'R', category: 'Rebord', thickness: t, outer: rect(0, 0, L - 2 * t, RIM_H), holes: [], position: [s * (L / 2 - t / 2), yRim, 0], rotation: [0, -90 * s, 0] })
}
// cadre intérieur (274) : avant/arrière à languettes d'angle, côtés à encoches, fenêtres pour les languettes du plateau
{
  const size = L - 2 * t, off = (size - BODY) / 2, fa = size - 2 * t, c = size / 2 - t / 2
  const A = plateOutline(fa, RIM_H, { left: { d: t }, right: { d: t } })
  const B = plateOutline(size, RIM_H, { left: { d: -t }, right: { d: -t } })
  for (const s of [1, -1]) {
    panels.push({ id: 'L', category: 'Rebord (doublure)', thickness: t, outer: A, holes: win(BODY, (fa - BODY) / 2), position: [0, yRim, s * c], rotation: [0, s > 0 ? 0 : 180, 0] })
    panels.push({ id: 'L', category: 'Rebord (doublure)', thickness: t, outer: B, holes: win(BODY, off), position: [s * c, yRim, 0], rotation: [0, -90 * s, 0] })
  }
}

const yBox = -t - HB / 2 + t / 2 // de y = -63 (bas) à y = 0 (languettes du haut dans PB)
const vB = HB - BOARD_FROM - t
// 4 parois : 3 mm plus longues, encoches en bas pour les languettes de la planche percée de 4 cm
const HA = HB + t
const wallA = plateOutline(IN, HA, { top: { d: t }, left: { d: t, a: 0, b: HB }, right: { d: t, a: 0, b: HB }, bottom: { d: -t } })
const wallB = plateOutline(OUTB, HA, { top: { d: t }, left: { d: -t, a: 0, b: HB }, right: { d: -t, a: 0, b: HB }, bottom: { d: -t, a: t, b: OUTB - t } })
const GUIDE = 10 // deuxième planche percée : 1 cm sous PB-01
const winA = [vB, GUIDE].flatMap((v) => spA.map(({ u0, u1 }) => rect(u0, v, u1 - u0, t)))
const winB = [vB, GUIDE].flatMap((v) => spA.map(({ u0, u1 }) => rect(t + u0, v, u1 - u0, t)))
for (const sg of [1, -1]) {
  panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: wallA, holes: winA, position: [0, -t - HA / 2 + t / 2, sg * (IN / 2 + t / 2)], rotation: [0, sg > 0 ? 0 : 180, 0] })
  panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: wallB, holes: winB, position: [sg * (IN / 2 + t / 2), -t - HA / 2 + t / 2, 0], rotation: [0, -90 * sg, 0] })
}
panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: plateOutline(IN, IN, { top: { d: t }, right: { d: t }, bottom: { d: t }, left: { d: t } }), holes: [circle(IN / 2, IN / 2, 18.95)], position: [0, -t - vB - t / 2, 0], rotation: [-90, 0, 0] })
panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: plateOutline(IN, IN, { top: { d: t }, right: { d: t }, bottom: { d: t }, left: { d: t } }), holes: [circle(IN / 2, IN / 2, 18.85)], position: [0, -t - GUIDE - t / 2, 0], rotation: [-90, 0, 0] })

// 2 demi-planches rectangulaires collées sous BP (sans crans) : chacune a un demi-rond de 35 mm sur le bord commun ; côte à côte elles forment un trou de 3,5 cm
const R35 = 17.5
const arc = Array.from({ length: 13 }, (_, i) => { const a = (Math.PI * i) / 12; return [Math.round((IN / 2 + R35 * Math.cos(a)) * 1e4) / 1e4, Math.round((IN / 2 - R35 * Math.sin(a)) * 1e4) / 1e4] })
const half = [[0, 0], [IN, 0], [IN, IN / 2], ...arc, [0, IN / 2]]
const yHalf = -t - vB - t - t / 2 // juste sous BP
panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: half, holes: [], position: [0, yHalf, -IN / 4], rotation: [-90, 0, 0] })
panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: half, holes: [], position: [0, yHalf, IN / 4], rotation: [-90, 0, 180] })

// planche du fond : carré de 5 cm percé de 4 cm, languettes sur ses 4 côtés dans les encoches des 4 parois
panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: plateOutline(IN, IN, { top: { d: t }, right: { d: t }, bottom: { d: t }, left: { d: t } }), holes: [circle(IN / 2, IN / 2, 18.95)], position: [0, -t - HB - t / 2, 0], rotation: [-90, 0, 0] })

// bordure du dessus : 4 bandes plates collées sur le rebord, pile à sa taille (6 mm de large, pas de débord), coins coupés droit
const FW = 2 * t, FC = L / 2 - FW / 2 // 137
const yTop = RIM_H - RIM_BELOW + t / 2
for (const sg of [1, -1]) {
  panels.push({ id: 'T', category: 'Rebord (dessus)', thickness: t, outer: rect(0, 0, L, FW), holes: [], position: [0, yTop, sg * FC], rotation: [-90, 0, 0] })
  panels.push({ id: 'T', category: 'Rebord (dessus)', thickness: t, outer: rect(0, 0, FW, L - 2 * FW), holes: [], position: [sg * FC, yTop, 0], rotation: [-90, 0, 0] })
}

// bloc collé sous PB autour de la boîte : un seul cadre de 96 x 96 percé du carré de la boîte, empilé sur 2 épaisseurs
const TW = 20, BLOCK = OUTB + 2 * TW // 96
for (const k of [0, 1]) panels.push({ id: 'PA', category: 'Dessous', thickness: t, outer: rect(0, 0, BLOCK, BLOCK), holes: [rect(TW, TW, OUTB, OUTB)], position: [0, -t - t / 2 - k * t, 0], rotation: [-90, 0, 0] })

writeFileSync('models/mangeoire-pinson.model.json', JSON.stringify({
  format: 'cnc-model', version: 1, id: 'mangeoire-pinson', name: 'Mangeoire pinson',
  description: 'Plateau carré de 28 cm doublé d’une planche dessous, rebord à double épaisseur, avec un support de tasseau dessous (boîte, planches percées de 4 cm, bloc de 2 cadres), tasseau de 1 m non découpé.',
  colors: { Plateau: '#d9b98a', Rebord: '#a9c4a0', 'Rebord (doublure)': '#d6a5b8', 'Rebord (dessus)': '#d8d08a', Dessous: '#9fb4d6' }, // une couleur par groupe
  panels,
}, null, 1))
await server.close()
