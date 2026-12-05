import { useMemo, useState, type ReactNode } from 'react'

export const Btn = ({ children, onClick, disabled, kind = 'primary', className = '' }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; kind?: 'primary' | 'ghost' | 'danger'; className?: string
}) => (
  <button onClick={onClick} disabled={disabled} className={`lol-sbtn ${kind === 'primary' ? 'primary' : kind === 'danger' ? 'danger' : ''} ${className}`}>
    {children}
  </button>
)
export const Card = ({ children, className = '', title }: { children: ReactNode; className?: string; title?: string }) => (
  <section className={`lol-card ${className}`}>
    {title && <h2>{title}</h2>}
    {children}
  </section>
)
export const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

export interface Col<T> {
  key: string; label: string; render?: (r: T) => ReactNode
  /** Sort value; columns without it are not sortable. */
  value?: (r: T) => number | string
  align?: 'left' | 'center' | 'right'
}
/** FM-style table: click a header to sort, click a row to select it. */
export function DataTable<T>({ rows, cols, rowKey, selected, onSelect, defaultSort, desc = true }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; selected?: string | null; onSelect?: (r: T) => void; defaultSort?: string; desc?: boolean
}) {
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(defaultSort ? { key: defaultSort, desc } : null)
  const sorted = useMemo(() => {
    const c = cols.find((x) => x.key === sort?.key)
    if (!c?.value) return rows
    const v = c.value, dir = sort!.desc ? -1 : 1
    return [...rows].sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ko')) * dir })
  }, [rows, cols, sort])
  return (
    <div className="overflow-x-auto">
      <table className="lol-table">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} style={{ textAlign: c.align ?? 'left' }} className={c.value ? 'sortable' : ''}
                onClick={() => c.value && setSort((p) => (p?.key === c.key ? { key: c.key, desc: !p.desc } : { key: c.key, desc: true }))}>
                {c.label}{sort?.key === c.key ? (sort.desc ? ' ▼' : ' ▲') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} className={`${selected === rowKey(r) ? 'sel' : ''} ${onSelect ? 'clickable' : ''}`} onClick={() => onSelect?.(r)}>
              {cols.map((c) => <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>{c.render ? c.render(r) : String(c.value?.(r) ?? '')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
