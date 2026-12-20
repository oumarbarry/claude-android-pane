// Pont entre un appareil Android et la page du téléphone.
//
// Même principe que scrcpy : on pousse scrcpy-server sur l'appareil, il encode
// l'écran en H.264 et reçoit les touchers. Ce serveur relaie la vidéo et les
// commandes à la page via un WebSocket. La page décode la vidéo avec WebCodecs.
//
// Lancer : bun viewer/server.ts   (port 8790, ou PORT=...)

import { connect, type Socket } from 'node:net'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const PORT = Number(process.env.PORT ?? 8790)
const HOME = homedir()

// ---------- Outils trouvés sur la machine

function firstExisting(paths: (string | undefined)[]): string | undefined {
  return paths.find(p => p !== undefined && existsSync(p))
}

const ADB =
  firstExisting([
    process.env.ADB,
    process.env.ANDROID_HOME && join(process.env.ANDROID_HOME, 'platform-tools/adb'),
    process.env.ANDROID_SDK_ROOT && join(process.env.ANDROID_SDK_ROOT, 'platform-tools/adb'),
    join(HOME, 'Library/Android/sdk/platform-tools/adb'),
  ]) ?? 'adb'

const SERVER_JAR = firstExisting([
  process.env.SCRCPY_SERVER_PATH,
  '/opt/homebrew/share/scrcpy/scrcpy-server',
  '/usr/local/share/scrcpy/scrcpy-server',
  '/usr/share/scrcpy/scrcpy-server',
])

async function run(cmd: string[], input?: string): Promise<string> {
  const p = Bun.spawn(cmd, { stdin: input === undefined ? 'ignore' : 'pipe', stdout: 'pipe', stderr: 'pipe' })
  if (input !== undefined && p.stdin) {
    p.stdin.write(input)
    p.stdin.end()
  }
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ])
  if (code !== 0) throw new Error((err || out).trim() || `${cmd[0]} a échoué (${code})`)
  return out
}

// scrcpy-server refuse un client d'une autre version : on prend celle de scrcpy installé.
async function scrcpyVersion(): Promise<string> {
  if (process.env.SCRCPY_VERSION) return process.env.SCRCPY_VERSION
  const out = await run(['scrcpy', '--version'])
  const version = out.match(/^scrcpy (\S+)/)?.[1]
  if (!version) throw new Error('Version de scrcpy introuvable')
  return version
}

// ---------- Lecture d'un flux TCP par blocs de taille connue

class Reader {
  private buf = Buffer.alloc(0)
  private wake: (() => void) | null = null
  private closed = false

  constructor(socket: Socket) {
    socket.on('data', chunk => {
      this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk
      this.wake?.()
    })
    socket.on('close', () => {
      this.closed = true
      this.wake?.()
    })
    socket.on('error', () => {})
  }

  async read(n: number): Promise<Buffer> {
    while (this.buf.length < n) {
      if (this.closed) throw new Error('connexion fermée')
      await new Promise<void>(resolve => (this.wake = resolve))
      this.wake = null
    }
    const out = this.buf.subarray(0, n)
    this.buf = this.buf.subarray(n)
    return out
  }
}

function openTcp(port: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = connect(port, '127.0.0.1', () => resolve(s))
    s.once('error', reject)
  })
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)))
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

// L'appareil annonce la taille de chaque bloc : au-delà de ces bornes, on coupe
// plutôt que de tout garder en mémoire (appareil défaillant ou malveillant).
const MAX_VIDEO_PACKET = 16 << 20
const MAX_CLIPBOARD = 1 << 20

// ---------- Session avec l'appareil

type Status =
  | { state: 'connecting'; message: string }
  | { state: 'connected'; device: string; serial: string }
  | { state: 'error'; message: string }

type Session = {
  serial: string
  control: Socket | null
  stop: () => void
}

type Page = Bun.ServerWebSocket<{ needsKeyFrame: boolean; hasFocus: boolean }>

let status: Status = { state: 'connecting', message: 'Recherche d’un appareil Android…' }
let session: Session | null = null
let lastSessionPacket: Buffer | null = null // taille de la vidéo
let lastConfigPacket: Buffer | null = null // paramètres H.264 (SPS/PPS)
const pages = new Set<Page>()

function setStatus(next: Status) {
  status = next
  const text = JSON.stringify({ type: 'status', ...next })
  for (const ws of pages) ws.send(text)
}

// Une page qui ne suit pas (panneau caché, machine chargée) perd des images :
// on saute ses images intermédiaires jusqu'à la prochaine image clé, sinon
// l'écran resterait abîmé jusque-là.
function broadcast(packet: Buffer, kind: 'meta' | 'key' | 'delta') {
  for (const ws of pages) {
    if (kind === 'delta' && ws.data.needsKeyFrame) continue
    if (kind === 'key') ws.data.needsKeyFrame = false
    if (ws.send(packet) <= 0 && kind !== 'meta') {
      ws.data.needsKeyFrame = true
      requestKeyFrame()
    }
  }
}

async function pickDevice(): Promise<string> {
  if (process.env.ANDROID_SERIAL) return process.env.ANDROID_SERIAL
  const out = await run([ADB, 'devices'])
  const ready = out
    .split('\n')
    .slice(1)
    .map(line => line.trim().split(/\s+/))
    .filter(([, state]) => state === 'device')
    .map(([serial]) => serial!)
  if (ready.length === 0) throw new Error('Aucun appareil Android trouvé. Lance un émulateur ou branche un téléphone.')
  return ready[0]!
}

async function startSession(): Promise<void> {
  if (!SERVER_JAR) throw new Error('scrcpy-server introuvable. Installe scrcpy : brew install scrcpy')
  const version = await scrcpyVersion()
  const serial = await pickDevice()
  const adb = (...args: string[]) => run([ADB, '-s', serial, ...args])

  setStatus({ state: 'connecting', message: `Connexion à ${serial}…` })
  await adb('push', SERVER_JAR, '/data/local/tmp/scrcpy-server.jar')

  const scid = Math.floor(Math.random() * 0x7fffffff).toString(16).padStart(8, '0')
  const socketName = `scrcpy_${scid}`
  const port = Number((await adb('forward', 'tcp:0', `localabstract:${socketName}`)).trim())

  const server = Bun.spawn(
    [
      ADB, '-s', serial, 'shell',
      'CLASSPATH=/data/local/tmp/scrcpy-server.jar', 'app_process', '/',
      'com.genymobile.scrcpy.Server', version,
      `scid=${scid}`, 'log_level=warn', 'tunnel_forward=true',
      'audio=false', 'control=true', 'video_codec=h264',
      'max_size=1920', 'max_fps=60', 'video_bit_rate=8000000',
      'clipboard_autosync=true', 'cleanup=true',
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  )

  // Tout ce qui est ouvert est refermé à l'arrêt, même si le démarrage échoue en
  // route : sinon chaque nouvelle tentative laisserait une redirection adb de plus.
  let video: Socket | null = null
  const current: Session = {
    serial,
    control: null,
    stop: () => {
      video?.destroy()
      current.control?.destroy()
      server.kill()
      run([ADB, '-s', serial, 'forward', '--remove', `tcp:${port}`]).catch(() => {})
    },
  }
  session = current

  // En mode « forward », adb accepte la connexion même si le serveur n'écoute
  // pas encore : le premier octet (« dummy byte ») confirme qu'il est prêt.
  let videoReader: Reader | null = null
  for (let attempt = 0; attempt < 100 && !video; attempt++) {
    const s = await openTcp(port).catch(() => null)
    if (s) {
      const r = new Reader(s)
      const ok = await Promise.race([r.read(1).then(() => true, () => false), sleep(1000).then(() => false)])
      if (ok) {
        video = s
        videoReader = r
        break
      }
      s.destroy()
    }
    await sleep(100)
  }
  if (!video || !videoReader) throw new Error('Le serveur scrcpy ne répond pas sur l’appareil.')
  current.control = await openTcp(port)
  video.setNoDelay(true)
  current.control.setNoDelay(true)

  const head = await withTimeout(videoReader.read(68), 5000, 'L’appareil ne répond plus.')
  const deviceName = head.subarray(0, 64).toString('utf8').replace(/\0[\s\S]*$/, '')
  if (head.readUInt32BE(64) !== 0x68323634) throw new Error('Codec vidéo inattendu (H.264 attendu)')
  setStatus({ state: 'connected', device: deviceName, serial })

  readDeviceMessages(current.control)
  await relayVideo(videoReader)
}

// Paquets vidéo : un en-tête de 12 octets puis les données encodées.
async function relayVideo(reader: Reader) {
  for (;;) {
    const head = await reader.read(12)
    if (head[0]! & 0x80) {
      lastSessionPacket = Buffer.from(head) // nouvelle taille (rotation)
      lastConfigPacket = null
      broadcast(lastSessionPacket, 'meta')
      continue
    }
    const size = head.readUInt32BE(8)
    if (size > MAX_VIDEO_PACKET) throw new Error('Paquet vidéo anormalement gros')
    const packet = Buffer.concat([head, await reader.read(size)])
    const isConfig = (head[0]! & 0x40) !== 0
    if (isConfig) lastConfigPacket = packet
    broadcast(packet, isConfig ? 'meta' : head[0]! & 0x20 ? 'key' : 'delta')
  }
}

// Messages de l'appareil : on recopie son presse-papiers dans celui du Mac, mais
// seulement quand tu es sur la page du téléphone. Sinon n'importe quelle app
// Android pourrait remplacer en douce ce que tu as copié sur le Mac (et piéger
// un collage dans le Terminal, par exemple).
async function readDeviceMessages(control: Socket) {
  const reader = new Reader(control)
  try {
    for (;;) {
      const type = (await reader.read(1))[0]
      if (type === 0) {
        const len = (await reader.read(4)).readUInt32BE(0)
        if (len > MAX_CLIPBOARD) throw new Error('presse-papiers trop gros')
        const text = (await reader.read(len)).toString('utf8')
        const userIsHere = [...pages].some(ws => ws.data.hasFocus)
        // Le texte que la page vient de coller sur le téléphone n'est pas une copie
        // de l'utilisateur : on ne l'envoie pas dans le presse-papiers du Mac.
        if (text === textSetByPage) textSetByPage = null
        else if (userIsHere && process.platform === 'darwin') await run(['pbcopy'], text).catch(() => {})
      } else if (type === 1) {
        await reader.read(8)
      } else if (type === 2) {
        await reader.read(2)
        await reader.read((await reader.read(2)).readUInt16BE(0))
      } else {
        throw new Error('message inconnu')
      }
    }
  } catch {
    // Connexion fermée ou message incompris : on coupe toute la session, la
    // boucle de keepConnected la relance proprement.
    session?.stop()
  }
}

// Relance la connexion tant que le serveur tourne : émulateur démarré plus tard,
// téléphone rebranché, etc.
async function keepConnected() {
  for (;;) {
    try {
      await startSession()
      setStatus({ state: 'connecting', message: 'Appareil déconnecté, nouvelle tentative…' })
    } catch (error) {
      setStatus({ state: 'error', message: (error as Error).message })
    }
    session?.stop()
    session = null
    lastSessionPacket = null
    lastConfigPacket = null
    await sleep(2000)
  }
}

// ---------- Commandes venues de la page

const SET_CLIPBOARD = 9
let textSetByPage: string | null = null
const RESET_VIDEO = 17

function sendControl(bytes: Uint8Array) {
  session?.control?.write(bytes)
}

// Au plus une demande d'image clé par seconde, quel que soit le nombre de pages.
let lastKeyFrameRequest = 0
function requestKeyFrame() {
  if (Date.now() - lastKeyFrameRequest < 1000) return
  lastKeyFrameRequest = Date.now()
  sendControl(Uint8Array.of(RESET_VIDEO))
}

// L'émulateur pivote comme un vrai téléphone qu'on tourne (capteurs compris).
// Un vrai téléphone : on bloque l'orientation, en alternant portrait et paysage.
async function rotate() {
  if (!session) throw new Error('Aucun appareil connecté')
  const adb = (...args: string[]) => run([ADB, '-s', session!.serial, ...args])
  if (session.serial.startsWith('emulator-')) {
    await adb('emu', 'rotate')
    return
  }
  const current = Number((await adb('shell', 'settings', 'get', 'system', 'user_rotation')).trim()) || 0
  await adb('shell', 'cmd', 'window', 'user-rotation', 'lock', String((current + 1) % 2))
}

async function screenshot(): Promise<string> {
  if (!session) throw new Error('Aucun appareil connecté')
  const dir = join(HOME, 'Desktop')
  mkdirSync(dir, { recursive: true })
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} à ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`
  const file = join(dir, `Capture Android ${stamp}.png`)
  const shot = Bun.spawn([ADB, '-s', session.serial, 'exec-out', 'screencap', '-p'], { stdout: 'pipe', stderr: 'ignore' })
  const png = Buffer.from(await new Response(shot.stdout).arrayBuffer())
  const isPng = png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if ((await shot.exited) !== 0 || !isPng) throw new Error('La capture d’écran a échoué')
  await Bun.write(file, png)
  return file
}

// ---------- Serveur web

const PAGE = new URL('./index.html', import.meta.url)
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`])

Bun.serve<{ needsKeyFrame: boolean; hasFocus: boolean }, never>({
  port: PORT,
  hostname: '127.0.0.1',
  async fetch(req, server) {
    const url = new URL(req.url)
    // Une page d'un autre site ne doit pas pouvoir piloter le téléphone, même en
    // faisant pointer son propre nom de domaine vers 127.0.0.1 (« DNS rebinding ») :
    // on n'accepte que nos deux noms locaux, pour l'hôte comme pour l'origine.
    if (!ALLOWED_HOSTS.has(req.headers.get('host') ?? '')) return new Response('Hôte refusé', { status: 403 })
    if (url.pathname === '/ws') {
      const origin = req.headers.get('origin')
      if (!origin || !ALLOWED_HOSTS.has(new URL(origin).host)) return new Response('Origine refusée', { status: 403 })
      const data = { needsKeyFrame: true, hasFocus: false }
      return server.upgrade(req, { data }) ? undefined : new Response('WebSocket attendu', { status: 400 })
    }
    if (url.pathname === '/') return new Response(Bun.file(PAGE), { headers: { 'content-type': 'text/html; charset=utf-8' } })
    return new Response('Introuvable', { status: 404 })
  },
  websocket: {
    open(ws) {
      pages.add(ws)
      ws.send(JSON.stringify({ type: 'status', ...status }))
      if (lastSessionPacket) ws.send(lastSessionPacket)
      if (lastConfigPacket) ws.send(lastConfigPacket)
      lastKeyFrameRequest = 0
      requestKeyFrame() // une image clé pour la nouvelle page
    },
    close(ws) {
      pages.delete(ws)
    },
    async message(ws, data) {
      // Rien de ce qui arrive ici ne doit pouvoir arrêter le pont : un message
      // mal formé est ignoré.
      try {
        if (typeof data !== 'string') {
          if (data.length === 0) return
          if (data[0] === SET_CLIPBOARD && data.length >= 14) {
            textSetByPage = data.subarray(14, 14 + data.readUInt32BE(10)).toString('utf8')
          }
          sendControl(data) // message de contrôle scrcpy déjà encodé par la page
          return
        }
        const cmd = JSON.parse(data) as { type?: string; value?: unknown } | null
        if (cmd?.type === 'focus') ws.data.hasFocus = cmd.value === true
        if (cmd?.type === 'rotate') await rotate()
        if (cmd?.type === 'screenshot') ws.send(JSON.stringify({ type: 'toast', message: 'Capture enregistrée sur le Bureau', file: await screenshot() }))
      } catch (error) {
        ws.send(JSON.stringify({ type: 'toast', message: (error as Error).message }))
      }
    },
  },
})

// Arrêt propre : on referme la redirection adb et le serveur sur l'appareil.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    session?.stop()
    process.exit(0)
  })
}

console.log(`Téléphone Android : http://localhost:${PORT}`)
keepConnected()
