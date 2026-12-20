import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

const PANE = 'android'
const ADB = 'adb' // adb doit être dans le PATH (platform-tools d'Android)

const frame = atom({ plugin: 'android-pane', key: 'frame' } as const, null)
const isLive = atom({ plugin: 'android-pane', key: 'isLive' } as const, false)
const error = atom({ plugin: 'android-pane', key: 'error' } as const, null)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'emu-android',
      description: "Ouvre l'écran de l'émulateur Android dans un panneau",
    })
    // ponytail: polls a screenshot every 1.5 s, a video stream (scrcpy) if it feels laggy
    $.clock.every(1500, async () => {
      if (!(await read($, isLive))) return
      const shot = await $.process.run([
        'sh', '-c',
        // a private temp dir per capture: no fixed path in the shared /tmp
        `D=$(mktemp -d) && "${ADB}" exec-out screencap -p > "$D/s.png" && sips -Z 900 "$D/s.png" >/dev/null && base64 -i "$D/s.png"; S=$?; rm -rf "$D"; exit $S`,
      ])
      if (shot.exitCode !== 0) {
        await update($, error, () => shot.stderr.trim() || 'Aucun émulateur Android trouvé (adb devices est vide).')
        return
      }
      await update($, error, () => null)
      await update($, frame, () => shot.stdout.replace(/\s/g, ''))
    })
    // The desktop app does not always route mod slash commands: open at load too.
    await update($, isLive, () => true)
    const opened = await $.ui.open({ id: PANE, title: 'Android' })
    if (!opened.isPlaced) $.ui.log('android-pane: ' + JSON.stringify(opened))
    return next(e)
  })

  on('command.run', { command: 'emu-android' }, async $ => {
    await update($, isLive, () => true)
    await $.ui.open({ id: PANE, title: 'Android' })
    return { text: 'Panneau Android ouvert.' }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) await update($, isLive, () => false)
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Image, Input } = $.ui.resolve(e)
    const png = await read($, frame)
    const problem = await read($, error)
    const adb = (...args: string[]) => $.process.run([ADB, 'shell', 'input', ...args])
    const key = (code: string) => () => adb('keyevent', code)

    const tap = async (text: string) => {
      // "x y" in percent of the screen, e.g. "50 90"
      const [px = NaN, py = NaN] = text.trim().split(/[\s,]+/).map(Number)
      if (!Number.isFinite(px) || !Number.isFinite(py)) return
      const size = await $.process.run([ADB, 'shell', 'wm', 'size'])
      const [w = 1080, h = 2400] = (size.stdout.match(/(\d+)x(\d+)\s*$/)?.slice(1) ?? ['1080', '2400']).map(Number)
      await adb('tap', String(Math.round((w * px) / 100)), String(Math.round((h * py) / 100)))
    }
    // adb shell hands its arguments to the phone's shell: quote the text so
    // characters like ; $ ' stay text instead of running as commands.
    // `input text` also wants spaces written as %s.
    const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
    const type = (text: string) => adb('text', shellQuote(text.replace(/ /g, '%s')))
    const swipe = (fromY: number, toY: number) => () =>
      adb('swipe', '540', String(fromY), '540', String(toY), '250')

    return (
      <Box flexDirection="column" gap={1}>
        {problem !== null && <Text color="error">{problem}</Text>}
        {png === null
          ? <Text dimColor>En attente de l'écran…</Text>
          : <Image source={{ png }} columns={40} rows={40} alt="Écran Android" />}
        <Box flexDirection="row" gap={1}>
          <Button key="back" onPress={key('KEYCODE_BACK')}>Retour</Button>
          <Button key="home" onPress={key('KEYCODE_HOME')}>Accueil</Button>
          <Button key="apps" onPress={key('KEYCODE_APP_SWITCH')}>Apps</Button>
          <Button key="up" onPress={swipe(1800, 600)}>Glisser ↑</Button>
          <Button key="down" onPress={swipe(600, 1800)}>Glisser ↓</Button>
        </Box>
        <Input key="tap" label="Toucher" placeholder="x y en % de l'écran, ex : 50 90" submitLabel="toucher" onSubmit={tap} />
        <Input key="type" label="Écrire" placeholder="texte à taper dans le champ actif" submitLabel="taper" onSubmit={type} />
      </Box>
    )
  })
}
