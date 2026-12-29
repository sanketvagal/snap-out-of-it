"""Turn a guess at the opponent's hand into what they might play.

Their cards count at printed Power. The only card text here is M.O.D.O.K., because his
discards feed Morbius. Everything else a card does is ignored.
"""
from collections import Counter
from itertools import combinations, product

from .engine import OPP, Chance, Reply, allows, capacity, leader, place_cost, play_out

RANDOM_SPOT = 0.25      # how often they put cards somewhere other than the best spot (my guess)


def modok_discards(turn, hand, loc):
    """Each Wong here makes M.O.D.O.K. go off once more. Swarm comes back as two copies."""
    total, swarms = 0, sum(name == "Swarm" for name, *_ in hand)
    others = len(hand) - swarms
    for _ in range(1 + sum(u.name == "Wong" for u in turn.board[OPP][loc])):
        total += others + swarms
        others, swarms = 0, min(2 * swarms, 7)
    return total


def respond(turn, hand, energy, rng):
    """What a simple opponent does with hand [(name, cost, power)]: spend the most Energy."""
    room = [capacity(turn, l) - len(turn.board[OPP][l]) for l in range(3)]
    groups = [g for size in range(len(hand) + 1) for g in combinations(hand, size)
              if sum(place_cost(turn, c) for _, c, _ in g) <= energy]
    groups.sort(key=lambda g: (-sum(c for _, c, _ in g), -sum(p for *_, p in g)))
    for group in groups:
        spots = [[l for l in range(3) if allows(turn, l, place_cost(turn, c), p)] for _, c, p in group]
        options = [locs for locs in product(*spots) if all(locs.count(l) <= room[l] for l in range(3))]
        if options:
            break
    left = [card for card in hand if card not in group]
    replies = []
    for locs in options:
        discards = sum(modok_discards(turn, left, l) for (name, *_), l in zip(group, locs) if name == "M.O.D.O.K.")
        replies.append(Reply(" + ".join(name for name, *_ in group) or "nothing",
                             tuple((name, p, l, c) for (name, c, p), l in zip(group, locs)), discards))
    if len(replies) == 1 or rng.random() < RANDOM_SPOT:
        return rng.choice(replies)

    def value(reply):
        result = play_out(turn, (), reply, Chance())
        return -leader(result, turn.locations), sum(max(-10, min(10, o - m)) for m, o in result)
    return max(replies, key=value)


def beliefs(turn, hands, energy, rng):
    """[(probability, Reply)] from a list of possible hands."""
    count = Counter(respond(turn, hand, energy, rng) for hand in hands)
    return [(n / len(hands), reply) for reply, n in count.most_common()]


class Predictor:
    """Deals possible opponent hands. Needs numpy and the Kaggle files."""

    def __init__(self, before=None):
        import numpy as np
        from predictor.decks import load_cards, load_decks, load_power
        from predictor.models import DeckMatch, next_month, training
        cards, power = load_cards(), load_power()
        self.ids = sorted(cards)
        self.number = {cards[c][0]: i for i, c in enumerate(self.ids)}
        self.card = [(*cards[c], power[c]) for c in self.ids]          # (name, cost, power)
        rows, _ = load_decks(cards)
        before = before or next_month(max(month for month, *_ in rows))
        with np.errstate(all="ignore"):    # numpy on Macs warns about correct results here
            self.model = DeckMatch(*training(rows, {c: i for i, c in enumerate(self.ids)}, before, 2))
        assert np.isfinite(self.model.share).all()

    def hands(self, shown, size, count, seed=0):
        import numpy as np
        row = np.zeros(len(self.ids), dtype=np.float32)
        row[[self.number[name] for name in shown]] = 1
        rng = np.random.default_rng(seed)
        return [[self.card[c] for c in hidden[:size]] for hidden in self.model.sample(row, count, rng)]
