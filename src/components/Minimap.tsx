import { useEffect, useRef } from 'react'
import { CHAMP_BY_ID, DDRAGON_VERSION, TEAM_BY_ID } from '../data'
import { BASE, CAMPS, CAMP_RESPAWN, LANES, OBJ_POS, lanePos, towerPos, type XY } from '../engine/mapGeo'
import type { MatchResult } from '../engine/matchSim'
import { DRAGON_KEY, MONSTER_ART, STRUCT_ART } from './monsters'

const BLUE = '#3b9cff', RED = '#ff4d5e', GOLD = '#c8aa6e'
const MAP_URL = `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/map/map11.png`

const ready = (im?: HTMLImageElement): im is HTMLImageElement => !!im && im.complete && im.naturalWidth > 0

// shared across minimaps so everything loads once
const assets: { map?: HTMLImageElement; art: Record<string, HTMLImageElement> } = { art: {} }
function loadAssets() {
  if (!assets.map) { assets.map = new Image(); assets.map.crossOrigin = 'anonymous'; assets.map.src = MAP_URL }
  for (const [k, url] of [...Object.entries(MONSTER_ART), ...Object.entries(STRUCT_ART)]) {
    if (!assets.art[k]) { const im = new Image(); im.src = url; assets.art[k] = im }
  }
}
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Canvas minimap. `timeRef` holds the current game time (seconds) and is read every animation frame. */
export function Minimap({ result, timeRef, size = 640 }: { result: MatchResult; timeRef: { current: number }; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const imgs = useRef<Record<string, HTMLImageElement>>({})

  useEffect(() => { loadAssets() }, [])
  useEffect(() => {
    for (const p of result.parts) {
      if (imgs.current[p.champId]) continue
      const im = new Image()
      im.src = CHAMP_BY_ID[p.champId].icon
      imgs.current[p.champId] = im
    }
  }, [result])

  useEffect(() => {
    const cv = ref.current!
    const dpr = window.devicePixelRatio || 1
    cv.width = size * dpr; cv.height = size * dpr
    const ctx = cv.getContext('2d')!
    ctx.scale(dpr, dpr)
    const S = size
    const px = (p: XY): XY => [p[0] * S, p[1] * S]
    let raf = 0

    // event times, computed once per game
    const killTimes = (pred: (e: MatchResult['events'][number]) => boolean) => result.events.filter(pred).map((e) => e.t).sort((a, b) => a - b)
    const dragonKills = killTimes((e) => e.type === 'dragon' && e.text.includes('드래곤 처치'))
    const soulTimes = killTimes((e) => e.type === 'dragon' && e.text.includes('영혼'))
    const elderKills = killTimes((e) => e.type === 'elder')
    const baronKills = killTimes((e) => e.type === 'baron')
    const lastBefore = (arr: number[], t: number) => arr.reduce((a, x) => (x <= t ? x : a), NaN)

    // champion trails (recent interpolated positions), reset when time jumps
    const trail: XY[][] = result.parts.map(() => [])
    let lastT = 0, lastPush = -99

    const drawMap = () => {
      if (ready(assets.map)) { ctx.drawImage(assets.map, 0, 0, S, S) }
      else {
        const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.75)
        g.addColorStop(0, '#1d3a2a'); g.addColorStop(1, '#10231a')
        ctx.fillStyle = g; ctx.fillRect(0, 0, S, S)
        ctx.strokeStyle = 'rgba(56,130,200,0.45)'; ctx.lineWidth = S * 0.075; ctx.lineCap = 'round'
        ctx.beginPath(); ctx.moveTo(S * 0.08, S * 0.08); ctx.lineTo(S * 0.92, S * 0.92); ctx.stroke()
        ctx.strokeStyle = 'rgba(190,170,110,0.55)'; ctx.lineWidth = S * 0.032
        for (const l of LANES) {
          ctx.beginPath()
          for (let i = 0; i <= 40; i++) { const [x, y] = px(lanePos(l, i / 40)); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y) }
          ctx.stroke()
        }
      }
      // slight vignette so icons and portraits stand out from the map art
      const v = ctx.createRadialGradient(S / 2, S / 2, S * 0.38, S / 2, S / 2, S * 0.78)
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.42)')
      ctx.fillStyle = v; ctx.fillRect(0, 0, S, S)
    }

    const outlined = (text: string, x: number, y: number, color = '#fff', font = `bold ${Math.round(S * 0.017)}px sans-serif`, baseline: CanvasTextBaseline = 'top') => {
      ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = baseline
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(text, x, y)
      ctx.fillStyle = color; ctx.fillText(text, x, y)
    }

    /** Round portrait with an optional ring, greyed-out state and a respawn arc (progress = share of the respawn still to go). */
    const portrait = (im: HTMLImageElement | undefined, xy: XY, size: number, o: { ring?: string; dim?: boolean; progress?: number; fallback?: string } = {}) => {
      const [x, y] = px(xy), r = size / 2
      ctx.save()
      if (o.dim) { ctx.globalAlpha = 0.55; ctx.filter = 'grayscale(1) brightness(0.8)' }
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.closePath()
      ctx.fillStyle = 'rgba(8,12,20,0.85)'; ctx.fill()
      ctx.save(); ctx.clip()
      if (ready(im)) ctx.drawImage(im, x - r, y - r, size, size)
      else { ctx.fillStyle = o.fallback ?? '#52525b'; ctx.fillRect(x - r, y - r, size, size) }
      ctx.restore()
      ctx.restore()
      ctx.lineWidth = Math.max(2, size * 0.09)
      ctx.strokeStyle = o.ring ?? 'rgba(200,170,110,0.9)'
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke()
      if (o.progress && o.progress > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(2, size * 0.1)
        ctx.beginPath(); ctx.arc(x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * o.progress); ctx.stroke()
      }
    }
    const struct = (key: string, xy: XY, size: number, o: { ring?: string; dim?: boolean } = {}) => {
      const [x, y] = px(xy), im = assets.art[key]
      ctx.save()
      if (o.dim) { ctx.globalAlpha = 0.4; ctx.filter = 'grayscale(1)' }
      if (o.ring) { ctx.fillStyle = o.ring + '55'; ctx.strokeStyle = o.ring; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, size * 0.62, 0, 7); ctx.fill(); ctx.stroke() }
      if (ready(im)) ctx.drawImage(im, x - size / 2, y - size / 2, size, size)
      else { ctx.fillStyle = o.ring ?? '#d4d4d8'; ctx.fillRect(x - size / 4, y - size / 4, size / 2, size / 2) }
      ctx.restore()
    }

    const draw = () => {
      const t = Math.min(timeRef.current, result.frames[result.frames.length - 1].t)
      const fi = Math.min(result.frames.length - 1, Math.floor(t / 10))
      const f0 = result.frames[fi], f1 = result.frames[Math.min(fi + 1, result.frames.length - 1)]
      const k = f1.t === f0.t ? 0 : (t - f0.t) / (f1.t - f0.t)
      ctx.clearRect(0, 0, S, S)
      drawMap()

      // --- jungle camps: real monster portraits, greyed with a timer ring while respawning ---
      CAMPS.forEach((c, i) => {
        const remaining = f0.campUp[i] - t
        const up = remaining <= 0
        const big = c.kind === 'blue' || c.kind === 'red'
        const size = S * (big ? 0.05 : c.kind === 'scuttle' ? 0.044 : 0.038)
        const ring = c.side === 'blue' ? BLUE : c.side === 'red' ? RED : '#7fd8ff'
        portrait(assets.art[c.kind], c.pos, size, { ring: up ? ring : ring + '88', dim: !up, progress: up ? 0 : Math.min(1, remaining / CAMP_RESPAWN[i]) })
        if (!up && (big || c.kind === 'scuttle') && remaining < 400) outlined(fmt(remaining), px(c.pos)[0], px(c.pos)[1] + size * 0.62, '#e8e2d0')
      })

      // --- nexus, inhibitors and towers ---
      for (const side of ['blue', 'red'] as const) {
        const color = side === 'blue' ? BLUE : RED
        struct('nexus', BASE[side], S * 0.075, { ring: color, dim: f0.towerDown[side].every((d) => d >= 4) })
        LANES.forEach((l, li) => {
          for (let tier = 0; tier < 3; tier++) {
            const alive = tier >= f0.towerDown[side][li]
            const at = towerPos(side, l, tier)
            struct('tower', at, S * 0.034, { ring: alive ? color : undefined, dim: !alive })
            if (tier === 2) {
              const b = BASE[side], kk = 0.1
              struct('inhib', [at[0] + (b[0] - at[0]) * kk, at[1] + (b[1] - at[1]) * kk], S * 0.032, { ring: alive ? color : undefined, dim: !alive })
            }
          }
        })
      }

      // --- epic monsters: the pit shows the real portrait of what is (or will be) there ---
      const taken = f0.dragons[0] + f0.dragons[1]
      const soul = f0.dragons[0] >= 4 || f0.dragons[1] >= 4
      const soulT = lastBefore(soulTimes, t)
      const dragonSize = S * 0.078
      if (soul) {
        const elderAt = Math.max(Number.isNaN(soulT) ? 0 : soulT, lastBefore(elderKills, t) || 0) + 360
        const up = t >= elderAt
        portrait(assets.art.elder, OBJ_POS.dragon, dragonSize, { ring: up ? '#ff9d3c' : '#ff9d3c88', dim: !up })
        if (!up) outlined(fmt(elderAt - t), px(OBJ_POS.dragon)[0], px(OBJ_POS.dragon)[1] + dragonSize * 0.62, '#ffd9a0')
      } else {
        const spawn = Math.max(300, (lastBefore(dragonKills, t) || -999) + 300)
        const up = t >= spawn
        const key = DRAGON_KEY[result.dragonOrder[Math.min(taken, result.dragonOrder.length - 1)]] ?? 'fire'
        portrait(assets.art[key], OBJ_POS.dragon, dragonSize, { ring: up ? GOLD : GOLD + '88', dim: !up })
        if (!up) outlined(fmt(spawn - t), px(OBJ_POS.dragon)[0], px(OBJ_POS.dragon)[1] + dragonSize * 0.62, '#e8e2d0')
      }
      // baron pit: grubs -> herald -> baron
      const grubsGone = f0.grubs[0] + f0.grubs[1] >= 3, heraldGone = f0.heralds[0] + f0.heralds[1] > 0
      const baronSpawn = Math.max(1200, (lastBefore(baronKills, t) || -999) + 420)
      let pit = 'grub', pitUp = t >= 360 && t < 840 && !grubsGone, pitAt = t < 360 ? 360 : 0
      if (t >= 840) { pit = 'herald'; pitUp = t < 1185 && !heraldGone; pitAt = 0 }
      if (t >= 1185) { pit = 'baron'; pitUp = t >= baronSpawn; pitAt = baronSpawn }
      portrait(assets.art[pit], OBJ_POS.baron, S * 0.078, { ring: pitUp ? '#a35cff' : '#a35cff88', dim: !pitUp })
      if (!pitUp && pitAt > t) outlined(fmt(pitAt - t), px(OBJ_POS.baron)[0], px(OBJ_POS.baron)[1] + S * 0.048, '#e0d0ff')

      // --- fight pulses ---
      for (const e of result.events) {
        const age = t - e.t
        if (age < 0 || age > 3.5 || (e.type !== 'kill' && !e.big)) continue
        const r = 8 + age * 14, a = 1 - age / 3.5
        const [x, y] = px([e.x, e.y])
        ctx.strokeStyle = `rgba(250,${e.type === 'kill' ? 80 : 190},60,${a})`; ctx.lineWidth = 3
        ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke()
      }

      // --- Teleport: casting ring at the start, a beam with a travelling orb during the dash, a burst on arrival ---
      for (const e of result.events) {
        if (e.type !== 'tp' || !e.from || e.dur === undefined) continue
        const age = t - e.t
        if (age < 0 || age > e.dur + 1.3) continue
        const ch = Math.min(age, 3), side = e.side === 'blue' ? BLUE : RED
        const [fx, fy] = px(e.from), [tx, ty] = px([e.x, e.y]), u = Math.max(0, Math.min(1, (age - 3) / Math.max(0.3, e.dur - 3)))
        ctx.save()
        ctx.lineCap = 'round'
        if (age < e.dur) {
          // the destination is marked from the first second of the channel
          ctx.strokeStyle = 'rgba(190,120,255,0.55)'; ctx.setLineDash([3, 4]); ctx.lineWidth = 1.5
          ctx.beginPath(); ctx.arc(tx, ty, 9 + 2 * Math.sin(age * 6), 0, 7); ctx.stroke(); ctx.setLineDash([])
        }
        if (age < 3.2) {
          // casting circle at the source: shrinks while the channel fills, with a sweeping arc
          const rr = 20 - 11 * (ch / 3), fill = ch / 3
          ctx.strokeStyle = 'rgba(190,120,255,0.9)'; ctx.lineWidth = 2.5
          ctx.beginPath(); ctx.arc(fx, fy, rr, 0, 7); ctx.stroke()
          ctx.strokeStyle = side; ctx.lineWidth = 3
          ctx.beginPath(); ctx.arc(fx, fy, rr + 4, -Math.PI / 2, -Math.PI / 2 + fill * Math.PI * 2); ctx.stroke()
          ctx.fillStyle = `rgba(190,120,255,${0.12 + 0.2 * fill})`; ctx.beginPath(); ctx.arc(fx, fy, rr, 0, 7); ctx.fill()
        } else if (age < e.dur) {
          const ox = fx + (tx - fx) * u, oy = fy + (ty - fy) * u
          const g = ctx.createLinearGradient(fx, fy, ox, oy)
          g.addColorStop(0, 'rgba(190,120,255,0)'); g.addColorStop(1, 'rgba(225,190,255,0.95)')
          ctx.strokeStyle = g; ctx.lineWidth = 3
          ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(ox, oy); ctx.stroke()
          ctx.fillStyle = '#f1e0ff'; ctx.shadowColor = '#b46cff'; ctx.shadowBlur = 12
          ctx.beginPath(); ctx.arc(ox, oy, 4.5, 0, 7); ctx.fill()
        } else {
          const k2 = (age - e.dur) / 1.3, rr = 8 + 26 * k2
          ctx.strokeStyle = `rgba(210,160,255,${1 - k2})`; ctx.lineWidth = 3
          ctx.beginPath(); ctx.arc(tx, ty, rr, 0, 7); ctx.stroke()
          ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k2)})`; ctx.lineWidth = 2
          ctx.beginPath(); ctx.arc(tx, ty, rr * 0.55, 0, 7); ctx.stroke()
        }
        ctx.restore()
      }

      // --- champion positions (interpolated), trails ---
      if (t < lastT - 0.5 || t - lastT > 15) trail.forEach((tr) => (tr.length = 0))
      lastT = t
      const cur: XY[] = result.parts.map((_, i) => {
        // walk through the simulation's sub-positions (recall, lane walks, camp routes) instead of cutting straight across the map
        const tr = f1.track?.[i]
        if (tr?.length) {
          const pts = [f0.pos[i], ...tr], x = k * (pts.length - 1), j = Math.min(pts.length - 2, Math.floor(x)), fr = x - j
          // a recall, teleport or respawn is a jump between two samples: appear at the destination instead of sliding across the map
          if (Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]) > 0.05) return (fr < 0.5 ? pts[j] : pts[j + 1]) as XY
          return [pts[j][0] + (pts[j + 1][0] - pts[j][0]) * fr, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * fr] as XY
        }
        const a = f0.pos[i], b = f1.pos[i]
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] as XY
      })
      if (t - lastPush >= 1.2 || t < lastPush) { lastPush = t; cur.forEach((p, i) => { if (f0.alive[i]) { trail[i].push(p); if (trail[i].length > 9) trail[i].shift() } else trail[i].length = 0 }) }
      result.parts.forEach((p, i) => {
        const tr = trail[i]
        if (tr.length < 2 || !f0.alive[i]) return
        const color = p.side === 'blue' ? BLUE : RED
        for (let s = 1; s < tr.length; s++) {
          const [x0, y0] = px(tr[s - 1]), [x1, y1] = px(tr[s])
          ctx.strokeStyle = color; ctx.globalAlpha = (s / tr.length) * 0.45; ctx.lineWidth = 3; ctx.lineCap = 'round'
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke()
        }
        ctx.globalAlpha = 1
      })

      // --- minion waves: small dots on each lane, blue behind the front line and red in front of it ---
      f0.waves?.forEach(([front, nb, nr], li) => {
        const lane = LANES[li]
        for (let m = 0; m < nb; m++) { const [x, y] = px(lanePos(lane, front - 0.006 - m * 0.0075)); ctx.fillStyle = BLUE; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.arc(x, y, S * 0.0048, 0, 7); ctx.fill() }
        for (let m = 0; m < nr; m++) { const [x, y] = px(lanePos(lane, front + 0.006 + m * 0.0075)); ctx.fillStyle = RED; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.arc(x, y, S * 0.0048, 0, 7); ctx.fill() }
        ctx.globalAlpha = 1
      })

      // --- wards: a small eye with a faint vision circle for as long as it lasts ---
      result.wards?.forEach((w) => {
        if (t < w.t0 || t > w.t1) return
        const [x, y] = px(w.at), col = w.side === 'blue' ? BLUE : RED, fade = Math.min(1, (w.t1 - t) / 8)
        ctx.globalAlpha = 0.12 * fade; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, S * 0.058, 0, 7); ctx.fill()
        ctx.globalAlpha = 0.9 * fade; ctx.fillStyle = w.control ? '#ff4fd8' : '#f5e66a'; ctx.strokeStyle = col; ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.arc(x, y, S * 0.0075, 0, 7); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1
      })

      // --- recall channels: a ring that fills while the champion stands still ---
      result.recalls?.forEach((rc) => {
        if (t < rc.start || t > rc.end) return
        const [x, y] = px(cur[rc.idx]), pr = (t - rc.start) / (rc.end - rc.start)
        ctx.strokeStyle = '#7fd8ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, S * 0.036, -Math.PI / 2, -Math.PI / 2 + pr * Math.PI * 2); ctx.stroke()
      })

      // --- dead champions wait at their fountain with a respawn countdown ---
      const R = S * 0.027
      result.parts.forEach((p, i) => {
        const dead = t >= f0.deadFrom[i] && t < f0.respawnAt[i]
        if (!dead) return
        const base = BASE[p.side], n = p.idx % 5
        const at: XY = [base[0] + (n - 2) * 0.036 + (p.side === 'blue' ? 0.03 : -0.03), base[1] + (p.side === 'blue' ? -0.075 : 0.075)]
        portrait(imgs.current[p.champId], at, R * 1.6, { ring: p.side === 'blue' ? BLUE : RED, dim: true })
        const [x, y] = px(at), h = R * 0.45
        ctx.strokeStyle = '#ff4d5e'; ctx.lineWidth = 2.5
        ctx.beginPath(); ctx.moveTo(x - h, y - h); ctx.lineTo(x + h, y + h); ctx.moveTo(x + h, y - h); ctx.lineTo(x - h, y + h); ctx.stroke()
        outlined(String(Math.max(0, Math.ceil(f0.respawnAt[i] - t))), x, y + R * 0.95, '#ffd0d0', `bold ${Math.round(S * 0.016)}px sans-serif`)
      })

      // --- living champions ---
      result.parts.forEach((p, i) => {
        if (t >= f0.deadFrom[i] && t < f0.respawnAt[i]) return
        const [x, y] = px(cur[i])
        const color = p.side === 'blue' ? BLUE : RED
        ctx.save()
        ctx.shadowColor = color; ctx.shadowBlur = 10
        ctx.beginPath(); ctx.arc(x, y, R + 1, 0, 7); ctx.fillStyle = color; ctx.fill()
        ctx.restore()
        ctx.save()
        ctx.beginPath(); ctx.arc(x, y, R - 1.5, 0, 7); ctx.closePath(); ctx.clip()
        const im = imgs.current[p.champId]
        if (ready(im)) ctx.drawImage(im, x - R, y - R, R * 2, R * 2)
        else { ctx.fillStyle = color; ctx.fill() }
        ctx.restore()
        ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.stroke()
        // level badge
        const lv = f0.level[i]
        ctx.fillStyle = '#0a0f18'; ctx.beginPath(); ctx.arc(x + R * 0.78, y + R * 0.78, R * 0.42, 0, 7); ctx.fill()
        ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke()
        ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(R * 0.62)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillText(String(lv), x + R * 0.78, y + R * 0.8)
        outlined(p.ign, x, y + R + 3, '#fff', `bold ${Math.round(S * 0.016)}px sans-serif`)
      })
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [result, size, timeRef])

  return <canvas ref={ref} style={{ width: size, height: size, maxWidth: '100%', aspectRatio: '1' }} className="mm-canvas" />
}

export const teamLabel = (id: string) => TEAM_BY_ID[id]?.short ?? id
