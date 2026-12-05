import { DraftScreen } from './screens/Draft'
import { Academy } from './screens/Academy'
import { Dashboard } from './screens/Dashboard'
import { MatchScreen } from './screens/Match'
import { MetaReport } from './screens/MetaReport'
import { PostMatch } from './screens/PostMatch'
import { Fixtures } from './screens/Fixtures'
import { Inbox } from './screens/Inbox'
import { LockerRoom } from './screens/LockerRoom'
import { SideChoiceScreen } from './screens/SideChoice'
import { Opposition } from './screens/Opposition'
import { Scouting } from './screens/Scouting'
import { Squad } from './screens/Squad'
import { StandingsScreen } from './screens/Standings'
import { CalendarScreen } from './screens/Calendar'
import { TeamSelect } from './screens/TeamSelect'
import { useGame } from './store/gameStore'
import { useEffect } from 'react'
import { audio, planningLayers } from './audio/audio'
import { AudioToggle } from './components/AudioToggle'
import { SHELL_SCREENS } from './store/gameStore'

export default function App() {
  const { screen, season, live, result, wrap } = useGame()
  // Browsers only allow audio after a user gesture: unlock on the first interaction.
  useEffect(() => {
    const unlock = () => audio.unlock()
    window.addEventListener('pointerdown', unlock, { once: false })
    window.addEventListener('keydown', unlock)
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock) }
  }, [])
  // Draft music plays on the team-select and draft screens only.
  useEffect(() => {
    // the draft screen drives its own layered music; the title screen plays the client's planning-phase track
    if (screen === 'title') audio.setMusic('planning', planningLayers())
    else if (screen !== 'draft') audio.stopMusic()
  }, [screen])
  // the shell has its own audio control in the sidebar
  return <><Screens screen={screen} season={season} live={live ?? wrap} result={result} />{!SHELL_SCREENS.includes(screen) && <AudioToggle />}</>
}

function Screens({ screen, season, live, result }: { screen: string; season: unknown; live: unknown; result: unknown }) {
  if (screen !== 'title' && !season) return <TeamSelect />
  if (screen === 'draft' && live) return <DraftScreen />
  if (screen === 'locker' && live) return <LockerRoom />
  if (screen === 'sides' && live) return <SideChoiceScreen />
  if (screen === 'match' && result) return <MatchScreen />
  if (screen === 'post' && result) return <PostMatch />
  switch (screen) {
    case 'dashboard': return <Dashboard />
    case 'inbox': return <Inbox />
    case 'squad': case 'roster': return <Squad />
    case 'academy': return <Academy />
    case 'opposition': return <Opposition />
    case 'fixtures': case 'schedule': return <Fixtures />
    case 'calendar': return <CalendarScreen />
    case 'competition': case 'standings': return <StandingsScreen />
    case 'meta': return <MetaReport />
    case 'scouting': return <Scouting />
    default: return <TeamSelect />
  }
}
