// Boîtier ESP32 : boîte fermée où la carte (57 × 28 mm (cavité 61 × 32, carte côté USB), rangées de 20 broches vers le bas) tient pile dans la cavité.
// Le dessous est percé de 2 × 20 trous de broches (pas 2,54 mm, rangées espacées de 25,4 mm) : la carte repose sur le plastique des barrettes, broches dans les trous.
// Un trou USB dans la paroi de gauche, un trou rond de 9 mm pour la caméra dans le dessus. Dessous et dessus : plaques à languettes qui entrent dans les encoches des 4 parois.
// node scripts/models/boitier-esp32.mjs  →  models/boitier-esp32.model.json
import { writeFileSync } from 'node:fs'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { plateOutline, windowsFor, circle, rect } = await server.ssrLoadModule('/src/models/helpers.ts')

const t = 3
// cotes de la carte (à ajuster si la carte mesurée est différente) : cavité = carte, aucun jeu
const BL = 57, END = 4 // longueur de la carte, espace en plus côté antenne (en face de l'USB)
const WI = BL + END
const BD = 28, SIDE = 2 // longueur, largeur de la carte, bois en plus entre les trous et la paroi de chaque côté
const DI = BD + 2 * SIDE // longueur (x), largeur (z)
const HI = 10 // hauteur libre : barrette 2,5 + carte 1,6 + module / USB / boutons
const PINS = 20, PITCH = 2.54, ROWS = 25.4, PIN_D = 1.1
const USB_W = 23, USB_Z = SIDE + 14.8, USB_Y0 = 5.5, USB_Y1 = 10.5 // 2 ports USB-C côte à côte (photo) : centre en z, de y = 5,5 à 10,5 depuis le dessous de la paroi
// caméra : trou rond de 9 mm, centré sur la largeur ; en longueur à 31 % depuis l'antenne (photo), mesuré depuis le côté USB, puis décalé de 2 mm vers le fond (côté antenne)
const CAM_D = 9, CAM_X = BL * 0.69 + 2, CAM_Z = DI / 2
// bout de bois debout : plaque de 20 mm de haut sur toute la largeur de la boîte (parois comprises), crantée dans le dessus, à 13 mm du bord du trou de caméra, de l'autre côté (côté USB)
const TAB_W = DI + 2 * t, TAB_H = 20, TAB_GAP = 13
// plaque à plat (H) crantée à 90° sur le haut de la plaque debout : même largeur, 13 mm de profondeur, entièrement du côté USB (la languette du haut de V entre dans les encoches de son bord)
const TOP_D = 13
const TAB_X = CAM_X - CAM_D / 2 - TAB_GAP - t // x de la face de la plaque la plus proche de l'USB
const HT = HI + 2 * t // hauteur des parois

const x0 = (BL - (PINS - 1) * PITCH) / 2
const holes = []
for (let i = 0; i < PINS; i++) for (const s of [-1, 1]) holes.push(circle(x0 + i * PITCH, DI / 2 + (s * ROWS) / 2, PIN_D / 2, 16))

const C = 'Boîtier'
// fond : rectangle plein sans crans, sous le dessous, qui couvre aussi l'épaisseur des parois (WI + 2t × DI + 2t), mêmes trous de broches (décalés de t : son coin est celui des parois)
const fondHoles = holes.map((h) => h.map(([x, y]) => [x + t, y + t]))
const base = plateOutline(WI, DI, { top: { d: t }, bottom: { d: t }, left: { d: t }, right: { d: t } })
const long = plateOutline(WI, HT, { top: { d: -t }, bottom: { d: -t }, left: { d: t }, right: { d: t } })
const zone = { a: t, b: t + DI }
const endSides = { top: { d: -t, ...zone }, bottom: { d: -t, ...zone }, left: { d: -t }, right: { d: -t } }
const usb = rect(USB_Z + t - USB_W / 2, HT - USB_Y1, USB_W, USB_Y1 - USB_Y0)

const Y = 2 * t // tout est remonté de deux plaques (S et F) pour que le dessous de la plaque S soit sur la grille (y = 0)
const panels = [
  { id: 'D', category: C, thickness: t, outer: base, holes, position: [WI / 2, Y + t / 2, DI / 2], rotation: [-90, 0, 0] },
  { id: 'F', category: C, thickness: t, outer: rect(0, 0, WI + 2 * t, DI + 2 * t), holes: fondHoles, position: [WI / 2, Y + -t / 2, DI / 2], rotation: [-90, 0, 0] },
  { id: 'S', category: C, thickness: t, outer: rect(0, 0, WI + 2 * t, DI + 2 * t), position: [WI / 2, Y + -t - t / 2, DI / 2], rotation: [-90, 0, 0] },
  { id: 'C', category: C, thickness: t, outer: base, holes: [circle(CAM_X, CAM_Z, CAM_D / 2, 48), ...windowsFor(TAB_W, t, TAB_X, false, 0, TAB_W, -t)], position: [WI / 2, Y + HI + t + t / 2, DI / 2], rotation: [-90, 0, 0] },
  { id: 'V', category: C, thickness: t, outer: plateOutline(TAB_W, TAB_H, { top: { d: t }, bottom: { d: t } }), position: [TAB_X + t / 2, Y + HI + 2 * t + TAB_H / 2, DI / 2], rotation: [0, -90, 0] },
  { id: 'H', category: C, thickness: t, outer: plateOutline(TOP_D, TAB_W, { right: { d: -t } }), position: [TAB_X + t - TOP_D / 2, Y + HI + 2 * t + TAB_H + t / 2, DI / 2], rotation: [-90, 0, 0] },
  { id: 'L', category: C, thickness: t, outer: long, position: [WI / 2, Y + HT / 2, -t / 2] },
  { id: 'L', category: C, thickness: t, outer: long, position: [WI / 2, Y + HT / 2, DI + t / 2] },
  { id: 'E', category: C, thickness: t, outer: plateOutline(DI + 2 * t, HT, endSides), holes: [usb], position: [-t / 2, Y + HT / 2, DI / 2], rotation: [0, -90, 0] },
  { id: 'E', category: C, thickness: t, outer: plateOutline(DI + 2 * t, HT, endSides), position: [WI + t / 2, Y + HT / 2, DI / 2], rotation: [0, -90, 0] },
]
writeFileSync('models/boitier-esp32.model.json', JSON.stringify({ format: 'cnc-model', version: 1, id: 'boitier-esp32', name: 'Boîtier ESP32', description: 'Boîte 61 × 32 × 10 mm pour une carte ESP32-S3 caméra (40 broches) : trous de broches dans le dessous et dans un fond plein, avec une plaque pleine sans trou en dessous, trou USB, trou de caméra dans le dessus avec une plaque debout de 20 mm sur toute la largeur, côté USB.', panels }, null, 1))
await server.close()
