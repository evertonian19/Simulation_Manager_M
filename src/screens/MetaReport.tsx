import { CHAMP_BY_ID } from '../data'
import { ChampIcon, TIER_COLOR } from '../components/Portraits'
import { AppShell } from '../components/AppShell'
import { Card } from '../components/ui'
import { currentPatch, useGame } from '../store/gameStore'

export function MetaReport() {
  const { season } = useGame()
  if (!season) return null
  const patch = currentPatch(season)
  const tiers = ['S', 'A', 'B'] as const
  return (
    <AppShell>
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <h1 className="lol-title text-xl font-black">메타 / 티어 — 패치 {patch.id}</h1>
      <p className="text-sm text-zinc-400">{patch.note}. 패치 {season.patches.length}개 적용 (3라운드마다 변경). 티어는 추정치이며 src/data/patches.json에서 수정할 수 있습니다.</p>
      <Card title="메타 성향">
        <div className="flex flex-wrap gap-3 text-sm">
          {Object.entries(patch.metaBias).map(([k, v]) => <span key={k} className="rounded bg-zinc-800 px-2 py-1">{k} <b className={(v ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}>{(v ?? 0) >= 0 ? '+' : ''}{(v ?? 0).toFixed(1)}</b></span>)}
        </div>
      </Card>
      {patch.changes && (
        <Card title="이번 패치 변경">
          <div className="flex flex-wrap gap-3">
            {patch.changes.map((c) => <div key={c.champId} className="flex items-center gap-1 text-xs"><ChampIcon id={c.champId} size={28} /><span style={{ color: TIER_COLOR[c.from] }}>{c.from}</span>→<b style={{ color: TIER_COLOR[c.to] }}>{c.to}</b></div>)}
          </div>
        </Card>
      )}
      {tiers.map((t) => {
        const list = Object.keys(patch.tiers).filter((id) => patch.tiers[id] === t && CHAMP_BY_ID[id])
        return (
          <Card key={t} title={`${t} 티어 (${list.length})`}>
            <div className="flex flex-wrap gap-1.5">{list.map((id) => <ChampIcon key={id} id={id} size={40} ring={TIER_COLOR[t]} />)}</div>
          </Card>
        )
      })}
    </div>
    </AppShell>
  )
}
