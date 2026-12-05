// Audio manager: plays the real League of Legends champ-select sounds (downloaded locally with `npm run fetch-audio` into public/audio, gitignored).
// There are deliberately no synthesized fallbacks: when a file is missing nothing plays, and `audio.hasFiles === false` tells the UI to show the fetch hint.
// The music layering and volumes mirror the League client (rcp-fe-lol-champ-select): a master base layer plus intensity layers that are added as
// more bans/picks are locked in.

export type SfxName =
  | 'banIntro' | 'pickIntro' | 'yourBan' | 'yourPick' | 'banAlly' | 'banEnemy' | 'pickLeftFirst' | 'pickLeft' | 'pickLeftDouble' | 'pickRight'
  | 'lockin' | 'lockinHover' | 'tick' | 'tickSmall' | 'hover' | 'click' | 'swap' | 'swapOk' | 'banClick' | 'toBanTrans' | 'toPickTrans'

const CS = '/audio/cs/'
export const SFX_FILE: Record<SfxName, string> = {
  banIntro: 'sfx-cs-draft-ban-ring-intro', pickIntro: 'sfx-cs-draft-pick-intro',
  yourBan: 'sfx-cs-draft-notif-yourban', yourPick: 'sfx-cs-draft-notif-yourpick',
  banAlly: 'sfx-cs-draft-ban-your-team', banEnemy: 'sfx-cs-draft-ban-enemy-team',
  pickLeftFirst: 'sfx-cs-draft-left-first-pick', pickLeft: 'sfx-cs-draft-left-pick-single', pickLeftDouble: 'sfx-cs-draft-left-pick-double', pickRight: 'sfx-cs-draft-right-pick-single',
  lockin: 'sfx-cs-lockin-button-click', lockinHover: 'sfx-cs-lockin-button-hover', tick: 'sfx-cs-timer-tick', tickSmall: 'sfx-cs-timer-tick-small',
  hover: 'sfx-uikit-grid-hover', click: 'sfx-uikit-grid-click', swap: 'sfx-cs-button-swap-click', swapOk: 'sfx-cs-notif-swaprequest-accepted',
  banClick: 'sfx-cs-draft-ban-button-click',
  toBanTrans: 'music-cs-draft-pickintent-to-ban-trans-01', toPickTrans: 'music-cs-draft-ban-to-pick-trans-01',
}

export interface Layer { file: string; vol: number; delay?: number }
const M = (n: string) => `music-cs-draft-${n}`
const V1 = 0.185, V2 = 0.2775, V3 = 0.37 // the client's three intensity steps

/** Layers for the lobby / team select (the client's planning phase). */
export const planningLayers = (): Layer[] => [{ file: M('pickintent-01'), vol: 0.37 }]

/** Intensity layer volume: V1 once `t[0]` actions are done, V2 from `t[1]`, V3 from `t[2]` (values read from the client's draft music code). */
const step = (done: number, t: [number, number, number]) => (done >= t[2] ? V3 : done >= t[1] ? V2 : done >= t[0] ? V1 : 0)

/** Ban phase: base layer (starts 1578 ms in) plus intensity layers 01/02 as bans are completed. */
export function banLayers(done: number): Layer[] {
  const l: Layer[] = [{ file: M('ban-base-layer-01'), vol: 0.37, delay: 1578 }]
  const a = step(done, [1, 2, 3]), b = step(done, [2, 3, 4])
  if (a) l.push({ file: M('ban-intensity-layer-01'), vol: a })
  if (b) l.push({ file: M('ban-intensity-layer-02'), vol: b })
  return l
}

/** Pick phase: base layer plus intensity layers 01-04 that fade in as picks are completed (0..10). */
export function pickLayers(done: number): Layer[] {
  const l: Layer[] = [{ file: M('pick-base-layer-01'), vol: 0.37 }]
  const T: [string, [number, number, number]][] = [['01', [1, 3, 5]], ['02', [2, 4, 6]], ['03', [4, 6, 7]], ['04', [6, 7, 8]]]
  for (const [n, t] of T) { const v = step(done, t); if (v) l.push({ file: M(`pick-intensity-layer-${n}`), vol: v }) }
  return l
}

const FINAL = M('finalization-60sec-01')
const STORE = 'lck-manager-audio-v1'
type Listener = () => void
interface Playing { src: AudioBufferSourceNode; gain: GainNode }

class AudioManager {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicBus: GainNode | null = null
  private buffers = new Map<string, Promise<AudioBuffer | null>>()
  private playing = new Map<string, Playing>()
  private masterStart = 0
  private want: { key: string; layers: Layer[] } | null = null
  private listeners = new Set<Listener>()
  volume = 0.5
  muted = false
  /** null = nothing tried yet, true = a real file loaded, false = every attempt so far hit a missing file. */
  hasFiles: boolean | null = null
  /** Counters for tests/debugging. */
  stats = { unlocked: false, sfx: 0, lastSfx: '', musicKey: '', layers: [] as string[], played: [] as string[] }

  constructor() {
    try {
      const raw = localStorage.getItem(STORE)
      if (raw) { const s = JSON.parse(raw); this.volume = Number(s.volume ?? 0.5); this.muted = !!s.muted }
    } catch { /* storage unavailable */ }
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  private emit() { this.listeners.forEach((l) => l()) }
  private save() { try { localStorage.setItem(STORE, JSON.stringify({ volume: this.volume, muted: this.muted })) } catch { /* ignore */ } }

  /** Must be called from a user gesture (browser autoplay policy). Safe to call repeatedly. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AC) return
      this.ctx = new AC()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.muted ? 0 : this.volume
      this.master.connect(this.ctx.destination)
      this.musicBus = this.ctx.createGain()
      this.musicBus.connect(this.master)
      this.stats.unlocked = true
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    if (this.want && !this.playing.size) this.applyMusic()
  }

  setVolume(v: number) { this.volume = Math.max(0, Math.min(1, v)); this.applyGain(); this.save(); this.emit() }
  setMuted(m: boolean) { this.muted = m; this.applyGain(); this.save(); this.emit() }
  private applyGain() {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03)
  }

  private load(url: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(url)
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(url)
          // the dev server answers missing files with index.html (200), so check the content type
          if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio')) { if (this.hasFiles === null) { this.hasFiles = false; this.emit() } return null }
          const buf = await this.ctx!.decodeAudioData(await res.arrayBuffer())
          if (!this.hasFiles) { this.hasFiles = true; this.emit() }
          return buf
        } catch { return null }
      })()
      this.buffers.set(url, p)
    }
    return p
  }

  // ----- music -----
  /** Switch the looping music to exactly this set of layers. Layers share one clock so they stay in sync; removed layers fade out. */
  setMusic(key: string, layers: Layer[]) {
    this.want = { key, layers }
    this.stats.musicKey = key; this.stats.layers = layers.map((l) => `${l.file}@${l.vol}`)
    if (this.ctx) this.applyMusic()
  }
  stopMusic() {
    this.want = null
    this.stats.musicKey = ''; this.stats.layers = []
    if (this.ctx) this.applyMusic()
  }

  private applyMusic() {
    const ctx = this.ctx!, bus = this.musicBus!
    const want = new Map((this.want?.layers ?? []).map((l) => [l.file, l]))
    const t = ctx.currentTime
    for (const [file, p] of [...this.playing]) {
      if (want.has(file)) continue
      p.gain.gain.cancelScheduledValues(t); p.gain.gain.setTargetAtTime(0, t, 0.25)
      setTimeout(() => { try { p.src.stop() } catch { /* ended */ } }, 1500)
      this.playing.delete(file)
    }
    for (const l of want.values()) {
      const cur = this.playing.get(l.file)
      if (cur) { cur.gain.gain.cancelScheduledValues(t); cur.gain.gain.setTargetAtTime(l.vol, t, 0.4); continue }
      const key = this.want!.key
      void this.load(`${CS}${l.file}.ogg`).then((buf) => {
        const now = this.want
        if (!buf || !now || now.key !== key || this.playing.has(l.file)) return
        const target = now.layers.find((x) => x.file === l.file)
        if (!target) return
        const g = ctx.createGain(); g.gain.value = 0
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = l.file !== FINAL
        src.connect(g).connect(bus)
        const at = ctx.currentTime, empty = this.playing.size === 0
        if (empty) this.masterStart = at + (l.delay ?? 0) / 1000
        const offset = src.loop ? Math.max(0, (at - this.masterStart) % buf.duration) : 0
        src.start(empty ? this.masterStart : at, offset)
        g.gain.setTargetAtTime(target.vol, at, 0.5)
        this.playing.set(l.file, { src, gain: g })
        this.stats.played.push(l.file)
      })
    }
  }
  /** Finalization (line-up) music plays once; the client starts it at 60 minus the time remaining, so a short offset is normal. */
  playFinalization(offset = 0) {
    this.setMusic('finalization', [{ file: FINAL, vol: 0.37 }])
    void offset
  }
  private duck(seconds: number) {
    if (!this.ctx || !this.musicBus) return
    const t = this.ctx.currentTime, g = this.musicBus.gain
    g.cancelScheduledValues(t); g.setTargetAtTime(0.45, t, 0.05); g.setTargetAtTime(1, t + seconds, 0.4)
  }

  // ----- one-shots -----
  private shot(url: string, vol: number, duck = 0) {
    if (!this.ctx || !this.master) return
    void this.load(url).then((buf) => {
      if (!buf) return
      const g = this.ctx!.createGain(); g.gain.value = vol
      const s = this.ctx!.createBufferSource(); s.buffer = buf; s.connect(g).connect(this.master!); s.start()
      this.stats.played.push(url.split('/').pop()!.replace('.ogg', ''))
      if (duck) this.duck(Math.min(duck, buf.duration))
    })
  }
  sfx(name: SfxName, vol = 1) {
    if (!this.ctx || !this.master) return
    this.stats.sfx++; this.stats.lastSfx = name
    this.shot(`${CS}${SFX_FILE[name]}.ogg`, vol)
  }
  /** A champion's own voice in champ select ("choose" on pick, "ban" on ban, "sfx" = its pick sound effect). */
  champ(kind: 'choose' | 'ban' | 'sfx', champId: string, vol = 1) {
    this.stats.lastSfx = `${kind}:${champId}`
    this.shot(`/audio/champ/${kind}/${champId}.ogg`, vol, 2.5)
  }
}

export const audio = new AudioManager()
if (typeof window !== 'undefined') (window as unknown as { __audio: AudioManager }).__audio = audio
