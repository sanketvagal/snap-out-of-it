"""Does predicting the opponent's hand win more last turns?

    python -m coach.evaluate [games]

Plays simulated games against real decks from September and October 2026, with no location
effects. On turn 6 the solver picks a play with
four different ideas of the opponent's hand. The real hand decides who wins. "No prediction"
wins the board as it stands, with the biggest lead it can.
"""
import random
import sys
from concurrent.futures import ProcessPoolExecutor

from .cards import CARDS, DECK
from .engine import ME, OPP, Reply, Turn, resolve
from .luck import Luck
from .opponent import Predictor, beliefs, respond
from .solver import judge, legal_plays, rank, win_chance

NOTHING = Reply("nothing")
TEST, SAMPLES, WORKERS = "2026-09", 60, 7
IDEAS = ("No prediction", "Any recent deck", "Predicted deck", "Knows their play")


class Dice:
    """Stands in for Chance and picks at random."""

    def __init__(self, rng):
        self.pick = lambda options: rng.choice(list(options))


def game_until_turn_6(their_deck, rng):
    """Both players spend as much Energy as they can, in random spots.

    Cards nobody can predict are dropped from my hand.
    """
    mine, theirs = rng.sample(sorted(DECK), 12), rng.sample(their_deck, 12)
    hand, their_hand, shown = mine[:3], theirs[:3], []
    turn = Turn([[[], [], []], [[], [], []]], hand, 0)
    for number in range(1, 7):
        turn.hand.append(mine[2 + number])
        their_hand.append(theirs[2 + number])
        turn.energy = number
        if number == 6:
            return turn, their_hand, shown
        plays = list(legal_plays(turn))
        spent = [sum(CARDS[c][0] for c, _ in p) for p in plays]
        play = rng.choice([p for p, s in zip(plays, spent) if s == max(spent)])
        cards, energy = [], number         # they play without looking, like I do
        for card in sorted(their_hand, key=lambda c: (-c[1], rng.random())):
            room = [l for l in range(3) if len(turn.board[OPP][l]) + sum(c[2] == l for c in cards) < 4]
            if card[1] <= energy and room:
                energy -= card[1]
                their_hand.remove(card)
                shown.append(card[0])
                cards.append((card[0], card[2], rng.choice(room), card[1]))
        reply = Reply("", tuple(cards), 0, tuple(their_hand), rng.randrange(10 ** 6))
        game = resolve(turn, play, reply, Dice(rng), last=False)
        their_hand = game.hands[OPP]
        turn = Turn(game.board, [c[0] for c in game.hands[ME] if c[0] in CARDS], 0,
                    discarded=[c[0] for c in game.piles[ME] if c[0] in CARDS], destroyed=game.destroyed,
                    destroyed_power=game.destroyed_power, discards=game.discards[ME], opp_discards=game.discards[OPP],
                    opp_discarded=game.piles[OPP], opp_played=len(cards), last=play[-1][0] if play else turn.last,
                    opp_last=cards[-1][0] if cards else turn.opp_last,
                    last_turn=tuple(l for _, l in play))


def run(job):
    seeds, decks = job
    predictor, results = Predictor(before=TEST), []
    for seed in seeds:
        rng = random.Random(seed)
        deck = [predictor.card[c] for c in decks[seed % len(decks)]]
        turn, their_hand, shown = game_until_turn_6(deck, rng)
        real = respond(turn, their_hand, 6, Luck(seed))
        guesses = []
        for known in ([], sorted({name for name, *_ in deck} & {*shown, *(c[0] for c in turn.opp_discarded)})):
            hands = predictor.hands(known, len(their_hand), SAMPLES, seed)
            guesses.append(beliefs(turn, hands, 6, seed + 1))
        guesses.append([(1, real)])
        play = max(legal_plays(turn), key=lambda p: judge(turn, p, NOTHING))
        row = [(win_chance(turn, play, real), win_chance(turn, play, NOTHING))]
        for guess in guesses:
            claimed, play = rank(turn, guess)[0]
            row.append((win_chance(turn, play, real), claimed))
        results.append(row)
    return results


def main():
    games = int(sys.argv[1]) if len(sys.argv) > 1 else 900
    from predictor.decks import load_cards, load_decks
    cards = load_cards()
    number = {c: i for i, c in enumerate(sorted(cards))}
    decks = sorted({tuple(sorted(number[c] for c in d)) for m, d, _ in load_decks(cards)[0] if m >= TEST})
    random.Random(0).shuffle(decks)
    with ProcessPoolExecutor(WORKERS) as pool:
        jobs = [(range(i, games, WORKERS), decks) for i in range(WORKERS)]
        rows = [row for part in pool.map(run, jobs) for row in part]
    print(f"{len(rows)} last turns\n\n{'':20}{'won':>8}{'expected':>10}")
    for i, idea in enumerate(IDEAS):
        won, claimed = (sum(r[i][k] for r in rows) / len(rows) for k in (0, 1))
        print(f"{idea:20}{won:8.1%}{claimed:10.1%}")
    rng = random.Random(0)
    for rival in (0, 1):
        gaps = [r[2][0] - r[rival][0] for r in rows]
        means = sorted(sum(rng.choices(gaps, k=len(gaps))) / len(gaps) for _ in range(1000))
        print(f"Predicted deck against {IDEAS[rival].lower()}: {sum(gaps) / len(gaps):+.1%}"
              f" (95% range {means[25]:+.1%} to {means[974]:+.1%})")


if __name__ == "__main__":
    main()
