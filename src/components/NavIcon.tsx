import type { Screen } from '../store/gameStore'

/** One consistent set of 20px line icons for the sidebar. */
const P: Partial<Record<Screen, string>> = {
  dashboard: 'M3 10.5 10 4l7 6.5V17a1 1 0 0 1-1 1h-3.5v-5h-5v5H4a1 1 0 0 1-1-1z',
  inbox: 'M3 5h14v10H3zM3 6l7 5 7-5',
  squad: 'M7 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM1.5 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5M14 8.5a2.5 2.5 0 1 0 0-5M15 12.2c2 .4 3.5 2 3.5 4.8',
  academy: 'M10 17V9M10 9c0-3 2-5 6-5 0 4-2 6-6 5zM10 12c0-2-1.5-4-5-4 0 3 1.5 5 5 4z',
  opposition: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM10 10h.01',
  calendar: 'M3.5 5.5h13v11h-13zM3.5 9h13M6.5 3.5v3M13.5 3.5v3M7 12h2M11 12h2',
  fixtures: 'M4 5h12v11H4zM4 8.5h12M7 3v3M13 3v3',
  competition: 'M6 3h8v5a4 4 0 0 1-8 0zM6 5H3.5c0 2.5 1 3.5 3 3.5M14 5h2.5c0 2.5-1 3.5-3 3.5M10 12v3M7 17h6',
  meta: 'M4 16V9M10 16V4M16 16v-5',
  scouting: 'M12.5 12.5 17 17M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z',
}

export function NavIcon({ id }: { id: Screen }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[id] ?? ''} />
    </svg>
  )
}
