"""Try every legal final turn and rank them by chance of winning."""
from itertools import permutations, product

from .engine import ME, can_play, capacity, cost, leader, outcomes, play_out


def legal_plays(turn):
    room = [capacity(turn, l) - len(turn.board[ME][l]) for l in range(3)]
    spots = {c: [l for l in range(3) if room[l] > 0 and can_play(turn, c, l)] for c in turn.hand}
    seen = set()
    for size in range(len(turn.hand) + 1):
        for cards in permutations(turn.hand, size):
            if cards in seen or sum(cost(turn, c) for c in cards) > turn.energy:
                continue
            seen.add(cards)
            for locs in product(*(spots[c] for c in cards)):
                if locs and turn.locations[locs[0]] == "Morag":
                    continue
                if all(locs.count(l) <= room[l] for l in range(3)):
                    yield tuple(zip(cards, locs))


def win_chance(turn, plays, reply):
    return sum(p for p, result in outcomes(lambda c: play_out(turn, plays, reply, c))
               if leader(result, turn.locations) > 0)


def rank(turn, beliefs):
    """beliefs: [(probability, Reply)]. Returns [(win chance, plays)], best first."""
    best = {}
    for plays in legal_plays(turn):
        chance = sum(p * win_chance(turn, plays, reply) for p, reply in beliefs)
        key = tuple(sorted(plays))         # keep only the best order of the same placement
        if key not in best or chance > best[key][0] + 1e-9:
            best[key] = (chance, plays)
    return sorted(best.values(), key=lambda r: -r[0])
