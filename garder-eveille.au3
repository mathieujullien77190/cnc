; Garde l'ordinateur éveillé : déplace la souris de 1 pixel toutes les 5 minutes.
; Lancer avec AutoIt3 (double-clic sur le fichier). Arrêt : icône AutoIt dans la zone de notification > Exit.
Opt("TrayAutoPause", 0)

Local Const $INTERVALLE = 5 * 60 * 1000 ; 5 minutes
Local $sens = 1

While True
    Sleep($INTERVALLE)
    Local $pos = MouseGetPos()
    ; 1 pixel d'un côté puis de l'autre, le curseur reste quasiment en place
    MouseMove($pos[0] + $sens, $pos[1], 0)
    $sens = -$sens
WEnd
