import { useEffect, useMemo, useState } from 'react'
import { AppShell } from '../components/AppShell'
import { Btn } from '../components/ui'
import { CAT_LABEL, buildInbox } from '../engine/inbox'
import { useGame } from '../store/gameStore'

export function Inbox() {
  const { season, userTeam, inboxRead, markRead, go, devLog, year } = useGame()
  const msgs = useMemo(() => (season && userTeam ? buildInbox(season, userTeam, devLog, year) : []), [season, userTeam, devLog, year])
  const [sel, setSel] = useState<string | null>(msgs[0]?.id ?? null)
  const cur = msgs.find((m) => m.id === sel) ?? msgs[0]
  useEffect(() => { if (cur) markRead(cur.id) }, [cur?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <AppShell crumb={cur?.title}>
      <div className="grid gap-4 p-6 lg:grid-cols-[360px_1fr]">
        <div className="lol-card !p-0">
          <ul className="max-h-[75vh] overflow-y-auto">
            {msgs.map((m) => {
              const unread = !inboxRead.includes(m.id)
              return (
                <li key={m.id} onClick={() => setSel(m.id)} className={`lol-row cursor-pointer !items-start !justify-start !gap-3 !py-3 ${cur?.id === m.id ? '!bg-[rgba(10,200,185,0.12)]' : ''}`}>
                  <i className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${unread ? 'bg-[#c1444a]' : 'bg-transparent'}`} />
                  <div className="min-w-0"><p className={`truncate text-sm ${unread ? 'font-bold text-[#f0e6d2]' : 'text-[#a09b8c]'}`}>{m.title}</p><p className="text-[11px] text-[#785a28]">{CAT_LABEL[m.cat]}</p></div>
                </li>
              )
            })}
          </ul>
        </div>
        <div className="lol-card">
          {cur ? (
            <>
              <p className="text-[11px] tracking-widest text-[#785a28]">{CAT_LABEL[cur.cat]}</p>
              <h2 className="!mb-4 !text-lg !normal-case !tracking-wide !text-[#f0e6d2]">{cur.title}</h2>
              <div className="space-y-2 text-sm leading-relaxed text-[#cdbe91]">{cur.body.map((l, i) => <p key={i}>{l}</p>)}</div>
              {cur.link && <div className="mt-5"><Btn onClick={() => go(cur.link!.screen)}>{cur.link.label} →</Btn></div>}
            </>
          ) : <p className="text-sm text-[#a09b8c]">메시지가 없습니다.</p>}
        </div>
      </div>
    </AppShell>
  )
}
