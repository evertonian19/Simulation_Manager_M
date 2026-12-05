import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MatchResult } from '../engine/matchSim'

export function GoldGraph({ result, upTo, height = 150 }: { result: MatchResult; upTo: number; height?: number }) {
  const data = result.frames.filter((f) => f.t <= upTo + 0.001).filter((_, i) => i % 3 === 0).map((f) => ({
    min: +(f.t / 60).toFixed(1), diff: f.teamGold[0] - f.teamGold[1],
  }))
  // axes follow the elapsed time only: a scale sized to the whole game would reveal when (and how lopsided) it ends
  const max = Math.max(3000, ...result.frames.filter((f) => f.t <= upTo + 0.001).map((f) => Math.abs(f.teamGold[0] - f.teamGold[1]))) * 1.1
  const xMax = upTo >= result.duration - 0.001 ? Math.ceil(result.duration / 60) : Math.max(15, Math.ceil(upTo / 60) + 2)
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 4, right: 8, left: -10, bottom: 0 }}>
        <defs>
          <linearGradient id="gd" x1="0" y1="0" x2="0" y2="1">
            <stop offset="50%" stopColor="#3b82f6" stopOpacity={0.6} /><stop offset="50%" stopColor="#ef4444" stopOpacity={0.6} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#27272a" />
        <XAxis dataKey="min" tick={{ fill: '#a1a1aa', fontSize: 11 }} type="number" domain={[0, xMax]} allowDataOverflow />
        <YAxis domain={[-max, max]} tick={{ fill: '#a1a1aa', fontSize: 11 }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
        <ReferenceLine y={0} stroke="#71717a" />
        <Tooltip formatter={(v) => [`${Number(v) > 0 ? '블루' : '레드'} +${Math.abs(Number(v)).toLocaleString()}`, '글로벌 골드']} contentStyle={{ background: '#18181b', border: '1px solid #3f3f46' }} />
        <Area type="monotone" dataKey="diff" stroke="#e4e4e7" fill="url(#gd)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}
