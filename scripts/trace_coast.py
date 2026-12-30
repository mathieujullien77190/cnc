#!/usr/bin/env python3
"""Trace le contour de côte d'une île sur une carte dessinée à l'encre.

Pipeline (tout en pixels de l'image source, y vers le bas) :
  1. seuil de l'encre ; effacement des zones à ignorer (--erase) ;
  2. suppression des vaguelettes : petits traits horizontaux isolés ;
  3. dilatation (--seal) pour fermer les trous du trait de côte ;
  4. remplissage de la mer depuis l'extérieur -> la terre = le reste ;
  5. fermeture de la terre (--close) pour boucher les chenaux étroits qui
     ont laissé fuir la mer vers l'intérieur ;
  6. contour extérieur de la plus grande île, retour à l'épaisseur du trait
     (l'écart dû à la dilatation est ôté par érosion), simplifié (--eps).

Sorties : un SVG (viewBox = pixels de l'image) et un aperçu PNG du contour
sur la carte.

Exemple :
  python scripts/trace_coast.py carte.webp out.svg --crop 0,0,470,897 \
      --erase 38,148,262,192
"""
import argparse
import cv2
import numpy as np
from PIL import Image


def box(s):
    return tuple(int(v) for v in s.split(","))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("svg")
    ap.add_argument("--crop", type=box, default=None, help="x0,y0,x1,y1 de la zone qui contient l'île")
    ap.add_argument("--erase", type=box, action="append", default=[], help="x0,y0,x1,y1 (repère image entière) à blanchir, répétable")
    ap.add_argument("--line", type=box, action="append", default=[], help="x0,y0,x1,y1 (repère image entière) : trait d'encre ajouté pour fermer la côte, répétable")
    ap.add_argument("--thr", type=int, default=150, help="seuil d'encre (0-255)")
    ap.add_argument("--seal", type=int, default=7, help="dilatation pour fermer la côte (px, impair)")
    ap.add_argument("--seal2", type=int, default=17, help="dilatation forte pour repérer les fuites (0 = non)")
    ap.add_argument("--inner", type=int, default=25, help="érosion du coeur de la terre forte (px)")
    ap.add_argument("--close", type=int, default=5, help="fermeture finale de la terre (px)")
    ap.add_argument("--eps", type=float, default=0.6, help="tolérance de simplification (px), 0 = aucune")
    ap.add_argument("--preview", default=None, help="PNG d'aperçu (défaut : <svg>.png)")
    a = ap.parse_args()

    im = np.array(Image.open(a.image).convert("L"))
    H, W = im.shape
    x0, y0, x1, y1 = a.crop or (0, 0, W, H)
    g = im.copy()
    for ex0, ey0, ex1, ey1 in a.erase:
        g[ey0:ey1, ex0:ex1] = 255
    g = g[y0:y1, x0:x1]
    ink = (g < a.thr).astype(np.uint8)

    # 2. vaguelettes : composantes d'encre petites, ou basses et larges
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    keep = np.zeros(n, bool)
    for i in range(1, n):
        x, y, w, h, area = st[i]
        wave = h < 22 and w > 30 and area < 2500
        keep[i] = area >= 150 and not wave
    ink = keep[lab].astype(np.uint8)
    # traits ajoutés à la main pour refermer une côte cachée ou interrompue
    for lx0, ly0, lx1, ly1 in a.line:
        cv2.line(ink, (lx0 - x0, ly0 - y0), (lx1 - x0, ly1 - y0), 1, 3)

    # 3-4. mer depuis l'extérieur (marge de 1 pour que le bord soit de la mer)
    P = 20
    ink = cv2.copyMakeBorder(ink, P, P, P, P, cv2.BORDER_CONSTANT, value=0)
    el = lambda k: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    def land_of(k):
        seal = cv2.dilate(ink, el(k))
        _, lab, _, _ = cv2.connectedComponentsWithStats((1 - seal).astype(np.uint8), connectivity=4)
        return (lab != lab[0, 0]).astype(np.uint8)

    land = land_of(a.seal)

    # 5. fuites de la mer vers l'intérieur : une côte plus épaissie (--seal2)
    # est fermée partout ; on n'en garde que le coeur (érodé de --inner), qui
    # ne touche jamais le vrai trait de côte, et on l'ajoute à la terre fine.
    if a.seal2 > a.seal:
        big = land_of(a.seal2)
        core = cv2.erode(big, el(a.inner))
        land = np.maximum(land, core)
    if a.close > 1:
        land = cv2.morphologyEx(land, cv2.MORPH_CLOSE, el(a.close))

    # plus grande île, trous remplis ; on revient au trait (érosion de la dilatation)
    _, lab, st, _ = cv2.connectedComponentsWithStats(land, connectivity=8)
    i = 1 + int(np.argmax(st[1:, 4]))
    isl = (lab == i).astype(np.uint8)
    cs, _ = cv2.findContours(isl, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    isl = np.zeros_like(isl)
    cv2.drawContours(isl, cs, -1, 1, cv2.FILLED)
    isl = cv2.erode(isl, el(a.seal - 1 if a.seal > 2 else 1))
    cs, _ = cv2.findContours(isl, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    if a.eps > 0:
        c = cv2.approxPolyDP(c, a.eps, True)
    pts = c[:, 0, :].astype(np.float64) - P + np.array([x0, y0])

    d = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + " Z"
    bx0, by0 = pts.min(axis=0)
    bx1, by1 = pts.max(axis=0)
    with open(a.svg, "w", encoding="utf-8") as f:
        f.write(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" '
            f'width="{W}" height="{H}">\n  <path d="{d}" fill="none" stroke="#000" stroke-width="1"/>\n</svg>\n'
        )
    print(f"{len(pts)} points, boite {bx0:.0f},{by0:.0f} -> {bx1:.0f},{by1:.0f} "
          f"({bx1 - bx0:.0f} x {by1 - by0:.0f} px), aire {cv2.contourArea(c):.0f} px2")

    prev = cv2.cvtColor(np.array(Image.open(a.image).convert("L")), cv2.COLOR_GRAY2BGR)
    cv2.polylines(prev, [pts.round().astype(np.int32).reshape(-1, 1, 2)], True, (0, 0, 255), 1)
    cv2.imwrite(a.preview or a.svg + ".png", prev)


if __name__ == "__main__":
    main()
