const UX = 'https://raw.communitydragon.org/latest/game/assets/ux/minimap/icons'
const CH = 'https://raw.communitydragon.org/latest/game/assets/characters'

/** Real monster portraits (circular in-game HUD art) so camps and epic monsters look like the game, just scaled down. */
export const MONSTER_ART: Record<string, string> = {
  blue: `${CH}/sru_blue/hud/bluesentinel_circle.png`,
  red: `${CH}/sru_red/hud/brambleback_circle.png`,
  gromp: `${CH}/sru_gromp/hud/gromp_circle.png`,
  wolves: `${CH}/sru_murkwolf/hud/greatermurkwolf_circle.png`,
  raptors: `${CH}/sru_razorbeak/hud/razorbeak_circle.png`,
  krugs: `${CH}/sru_krug/hud/ancientkrug_circle.png`,
  scuttle: `${CH}/sru_crab/hud/crab_circle_0.png`,
  baron: `${CH}/sru_baron/hud/baron_circle.png`,
  herald: `${CH}/sru_riftherald/hud/sruriftherald_circle.png`,
  grub: `${CH}/sru_horde/hud/sru_voidgrub_circle.png`,
  elder: `${CH}/sru_dragon_elder/hud/dragon_circle_elder.png`,
  fire: `${CH}/sru_dragon_fire/hud/dragon_circle_fire.png`,
  earth: `${CH}/sru_dragon_earth/hud/dragon_circle_earth.png`,
  water: `${CH}/sru_dragon_water/hud/dragon_circle_water.png`,
  air: `${CH}/sru_dragon_air/hud/dragon_air_circle.png`,
  // no HUD portrait exists for these two drakes: flat minimap icons instead
  hextech: `${UX}/dragon_hextech.png`,
  chemtech: `${UX}/dragon_chemtech.png`,
}
export const STRUCT_ART: Record<string, string> = {
  tower: `${UX}/icon_ui_tower_minimap.png`, inhib: `${UX}/icon_ui_inhibitor_minimap_v2.png`, nexus: `${UX}/icon_ui_nexus_minimap_v2.png`,
}
/** Korean drake name (engine) -> portrait key. */
export const DRAGON_KEY: Record<string, string> = { 화염: 'fire', 대지: 'earth', 바다: 'water', 바람: 'air', 마법공학: 'hextech', 화학공학: 'chemtech' }
