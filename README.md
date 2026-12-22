# Claude Android Pane

Un téléphone Android dans Claude Desktop, à côté de la conversation : l'écran en vidéo fluide, et on clique, glisse et tape directement dessus.

Même principe qu'Android Studio : l'émulateur tourne sans fenêtre et un petit pont local relaie son écran. Ici le pont s'appuie sur [scrcpy](https://github.com/Genymobile/scrcpy), donc ça marche aussi avec un vrai téléphone branché en USB.

## Prérequis

- Android Studio (pour `adb` et l'émulateur), ou au moins les outils `platform-tools`
- `scrcpy` : `brew install scrcpy`
- [Bun](https://bun.sh)

## Lancer

1. Lancer le pont : `bun viewer/server.ts`
2. Ouvrir `http://localhost:8790` dans le panneau navigateur de Claude Desktop. Avec le fichier `.claude/launch.json` fourni, Claude l'ouvre tout seul quand on lui demande « ouvre le téléphone Android ».
3. Choisir l'appareil avec le premier bouton de la barre de droite. Le menu liste les émulateurs créés dans Android Studio, allumés ou éteints, et les téléphones branchés. Choisir un émulateur éteint le démarre sans fenêtre : il reste allumé quand on ferme le pont. Le même menu propose « Éteindre » pour l'émulateur affiché ; le bouton marche/arrêt de la barre, lui, met seulement l'écran en veille.

## Commandes

| Geste | Effet |
| --- | --- |
| Clic, glisser | Toucher, faire défiler |
| Molette, trackpad | Défilement |
| Clic droit | Retour |
| Clic molette | Accueil |
| Clavier | Tape dans le champ actif (accents compris) |
| ⌘ V | Colle le presse-papiers du Mac dans le téléphone |
| ⌘ +, ⌘ −, ⌘ 0, pincement | Zoom, ajuster à l'espace |

Copier du texte sur le téléphone le met aussi dans le presse-papiers du Mac, seulement pendant que la page du téléphone est au premier plan. La barre de droite reprend celle de l'émulateur : choix de l'appareil, veille, volume, rotation, capture d'écran (enregistrée sur le Bureau), notifications, retour, accueil, apps récentes, zoom.

## Variables utiles

- `PORT` : port du pont (8790 par défaut)
- `ANDROID_SERIAL` : l'appareil affiché au démarrage du pont (sinon le premier prêt)
- `ADB`, `SCRCPY_SERVER_PATH` : chemins si les outils ne sont pas aux emplacements habituels

## Bon à savoir

- Image système Android 16 avec le profil Pixel 7 : la barre d'état peut être rognée en haut (l'heure coupée). Solution : `adb shell cmd overlay disable com.android.internal.emulation.pixel_7` puis `adb shell cmd overlay disable com.android.systemui.emulation.pixel_7`.
- Le pont n'écoute que sur `127.0.0.1`. Il refuse les pages d'autres sites, y compris celles qui font pointer leur nom de domaine vers ta machine.
- Un programme qui tourne sur ton Mac peut voir et piloter le téléphone à travers le pont. C'est déjà le cas avec `adb` lui-même, qui n'a aucune authentification en local : le pont n'ouvre pas de porte de plus.
- Le presse-papiers du téléphone ne remplace celui du Mac que pendant que tu es sur la page du téléphone, pour qu'une app Android ne puisse pas glisser un texte piégé dans ce que tu colles ailleurs.

## Pourquoi le panneau navigateur et pas un panneau natif

La première version, gardée sur la branche `pane-only`, était un mod Claude Code : un panneau natif de Claude Desktop. L'interface des mods l'a vite limitée :

- **Des images, pas de vidéo.** Un mod n'affiche que des images fixes. Pour suivre l'écran, il renvoie une capture entière (environ 500 Ko) à chaque changement, et Claude Desktop remplace l'image d'un bloc. Résultat : quelques images par seconde au mieux, et un écran qui clignote.
- **Pas de clic sur l'image.** L'élément image d'un mod ne reçoit pas la souris. Le seul élément qui la reçoit (`Client`) ne sait pas dessiner d'image : il faudrait le poser par-dessus et deviner où tombe chaque pixel.
- **Pas d'accès au HTML.** Antigravity intègre l'émulateur parce qu'il modifie son propre code. Un mod ne touche pas au HTML de Claude Desktop.

Le panneau navigateur de Claude Desktop, lui, affiche une vraie page web : la vidéo est décodée par le navigateur (WebCodecs), la souris et le clavier arrivent tels quels. D'où cette version.

## Idées pour plus tard

- Créer un émulateur depuis le menu (il faut souvent télécharger une image système d'environ 1,5 Go).
