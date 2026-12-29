/** A match to solve. Add another one by exporting its data and describing it here. */
import data from './data/match4.json' with { type: 'json' }
import type { Belief, Play, Reply, Turn } from './engine/types.ts'

export interface Match {
  turn: Turn
  played: Play[] // what I did
  reply: Reply // what they did
  replyText: string
  beliefs: Belief[] // what they could have done, from the deck predictor
  places: string[] // what each location does
}

export const lostMatch: Match = {
  ...(data as unknown as Pick<Match, 'turn' | 'played' | 'reply' | 'beliefs'>),
  replyText: 'They played M.O.D.O.K. in the middle. With two Wongs there, they discarded 13 cards and Morbius grew to 31.',
  places: ['The strongest card here gets +3 Power.', 'It already gave each location a Squirrel.', 'It already turned the cards here into Hulks.'],
}

/** What the cards in my hand do. */
export const CARD_TEXT: Record<string, string> = {
  'Lady Sif': 'Discards your highest-Cost card.',
  Hela: 'Brings back every card you discarded, at random locations.',
  Dracula: 'When the game ends, discards a card from your hand and gains its Power.',
  Blade: 'Discards the rightmost card in your hand.',
  'Black Cat': "Discards herself if she's in your hand when the turn ends.",
}
