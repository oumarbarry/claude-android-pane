# Claude Android Pane (version panneau)

Un mod Claude Code qui affiche l'écran d'un émulateur Android dans un panneau natif de Claude Desktop, avec des boutons Retour, Accueil, Apps et Glisser, un champ pour toucher un point de l'écran et un champ pour taper du texte.

C'est la première version du projet. La branche `main` l'a remplacée par une vidéo cliquable dans le panneau navigateur de Claude Desktop.

## Les limites qui ont mené à la branche `main`

Elles viennent de l'interface des mods, pas du code de ce mod :

- **Des images, pas de vidéo.** Un mod n'affiche que des images fixes. Ce mod prend une capture toutes les 1,5 s et la renvoie en entier (environ 500 Ko). Claude Desktop remplace l'image d'un bloc, d'où un écran saccadé qui clignote.
- **Pas de clic sur l'image.** L'élément image d'un mod ne reçoit pas la souris. Pour toucher l'écran, il faut écrire une position (« 50 90 » = milieu en bas) dans un champ.
- **Commande pas toujours transmise.** Claude Desktop ne passe pas toujours `/emu-android` au mod. Le panneau s'ouvre donc tout seul au chargement.

## Installer

Copier ce dossier dans le dossier des mods de la session, ou lancer Claude Code avec `--plugin-dir <ce dossier>`. Il faut un émulateur démarré et `adb` dans le `PATH` (il est dans le dossier `platform-tools` du SDK Android, par exemple `~/Library/Android/sdk/platform-tools` sur Mac).
