import { leagueGames } from './games'
leagueGames().then((g) => { console.log('player-games', g.length, 'games', new Set(g.map((x) => x.gameId)).size, 'players', new Set(g.map((x) => x.link)).size) })
