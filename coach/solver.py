"""Try every legal final turn and rank them by chance of winning."""
from itertools import permutations, product

from .engine import ME, capacity, cost, cushion, held, leader, most_cards, outcomes, play_out, spots

OUTCOMES = 40       # enough random outcomes per reply, because there are hundreds of replies


def legal_plays(turn):
    room = [capacity(turn, l) - len(turn.board[ME][l]) for l in range(3)]
    where = {c: spots(turn, ME, held(turn, c)) for c in turn.hand}
    prices = {c: cost(turn, c) for c in turn.hand}
    seen = set()
    for size in range(min(len(turn.hand), most_cards(turn, ME)) + 1):
        for cards in permutations(turn.hand, size):
            if cards in seen or sum(prices[c] for c in cards) > turn.energy:
                continue
            seen.add(cards)
            for locs in product(*(where[c] for c in cards)):
                if locs and turn.locations[locs[0]] == "Morag":
                    continue
                if all(locs.count(l) <= room[l] for l in range(3)):
                    yield tuple(zip(cards, locs))


def judge(turn, plays, reply, limit=OUTCOMES):
    """(win chance, average cushion) against one reply."""
    chance = lead = 0
    for p, result in outcomes(lambda c: play_out(turn, plays, reply, c), limit):
        chance += p * (leader(result, turn.locations) > 0)
        lead += p * cushion(result, turn.locations)
    return chance, lead


def win_chance(turn, plays, reply):
    return judge(turn, plays, reply)[0]


def rank(turn, beliefs, quick=30, keep=15):
    """beliefs: [(probability, Reply)]. Returns [(win chance, plays)], best first.

    Plays with the same win chance are sorted by cushion. With many beliefs, it tries every
    play on the likeliest few, then only the best `keep` plays on all of them.
    """
    options = list(legal_plays(turn))
    if len(beliefs) > quick:
        likeliest = sorted(beliefs, key=lambda b: -b[0])[:quick]
        options = [plays for _, plays in score(turn, options, likeliest)[:keep]]
    return score(turn, options, beliefs)


def score(turn, options, beliefs):
    best = {}
    for plays in options:
        judged = [(p, *judge(turn, plays, reply)) for p, reply in beliefs]
        value = (round(sum(p * c for p, c, _ in judged), 9), round(sum(p * l for p, _, l in judged), 9))
        key = tuple(sorted(plays))         # keep only the best order of the same placement
        if key not in best or value > best[key][0]:
            best[key] = (value, plays)
    return [(value[0], plays) for value, plays in sorted(best.values(), key=lambda r: r[0], reverse=True)]
