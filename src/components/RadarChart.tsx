import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart as RC, ResponsiveContainer } from 'recharts'
import { ATTR_LABEL } from '../engine/playerInsight'
import type { PlayerAttrs } from '../types'

export function AttrRadar({ attrs, color = '#c8aa6e', height = 220 }: { attrs: PlayerAttrs; color?: string; height?: number }) {
  const data = (Object.keys(ATTR_LABEL) as (keyof PlayerAttrs)[]).map((k) => ({ stat: ATTR_LABEL[k], value: attrs[k] }))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <RC data={data} outerRadius="72%">
        <PolarGrid stroke="#3c3c41" />
        <PolarAngleAxis dataKey="stat" tick={{ fill: '#a09b8c', fontSize: 11 }} />
        <PolarRadiusAxis domain={[40, 100]} tick={false} axisLine={false} />
        <Radar dataKey="value" stroke={color} fill={color} fillOpacity={0.35} isAnimationActive={false} />
      </RC>
    </ResponsiveContainer>
  )
}
