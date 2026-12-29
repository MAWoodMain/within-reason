export interface AtlasUnit {
  id: string
  name: string
  faction: string
  kind: 'unit' | 'building'
  description: string
  tier?: number
  metal?: number
  energy?: number
  buildTime?: number
  health?: number
  speed?: number
  range?: number
  sight?: number
  buildPower?: number
  tdCost?: number
  bounty?: number
  livesCost?: number
  builds?: string[]
  image?: string
  model?: { url: string; texture?: string; secondary?: string }
  sounds?: { name: string; url: string }[]
}
