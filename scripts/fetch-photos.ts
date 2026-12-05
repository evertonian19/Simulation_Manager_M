// Downloads real player photos into public/photos/ (gitignored, local use only).
// Usage: npm run fetch-photos [-- --force] [-- --only=faker,chovy]
// Sources, in order: lolesports.com, Leaguepedia/Fandom, Wikimedia. Photos belong to their owners; never commit or redistribute them.
import { main } from './photos/index'

await main()
