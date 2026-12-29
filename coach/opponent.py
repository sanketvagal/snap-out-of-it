"""Turn a guess at the opponent's hand into what they might play."""
from collections import Counter
from itertools import combinations, product

from .effects import ON_REVEAL
from .engine import ME, OPP, Chance, Reply, capacity, leader, most_cards, play_out, price, spots
from .luck import Luck
from .triggers import TABLES

RANDOM_SPOT = 0.25      # how often they don't find their best play (my guess)
TRIES = 30              # plays they think about
USES_HAND = {"M.O.D.O.K.", "Blade", "Lady Sif", "Sword Master", "Colleen Wing", "Corvus Glaive", "Gambit",
             "Anti-Polar Magneto", "Devil Dinosaur", "Strong Guy", "Dracula", "Moon Girl", "Mother Askani",
             "Red Wolf Fractured Frontier", "Moon Knight", "Zombie Power Man"}   # cards that care what they still hold
READS_THEIR_HAND = {"Ronan the Accuser", "Mirage", "White Queen", "Black Bolt", "Moon Knight"}
USES_LUCK = set(ON_REVEAL).union(*TABLES)


def respond(turn, hand, energy, rng):
    """What a decent opponent does with hand [(name, cost, power)]. rng is a Luck.

    They spend all the Energy they can, or 1 less, and pick the play that looks best if I
    do nothing.
    """
    room = [capacity(turn, l) - len(turn.board[OPP][l]) for l in range(3)]
    where = [spots(turn, OPP, card) for card in hand]
    prices = [price(turn, OPP, card, turn.destroyed) for card in hand]
    options = {}
    for size in range(min(len(hand), most_cards(turn, OPP)) + 1):
        for group in combinations(range(len(hand)), size):
            spent = sum(prices[i] for i in group)
            if spent <= energy:
                for locs in product(*(where[i] for i in group)):
                    if all(locs.count(l) <= room[l] for l in range(3)):
                        options.setdefault(spent, []).append((group, locs))
    most = max(options)
    choices = options[most] + options.get(most - 1, [])

    def reply(choice):
        group, locs = choice
        plays = sorted(zip(group, locs), key=lambda p: hand[p[0]][1])   # cheap cards first
        names = [hand[i][0] for i, _ in plays]
        texts = set(names) | {u.text for loc in turn.board[OPP] for u in loc}
        mine = {u.text for loc in turn.board[ME] for u in loc} | set(turn.hand)
        matters = texts & USES_HAND or mine & READS_THEIR_HAND or any(c[0] in ("Black Cat", "Makkari") for c in hand)
        left = tuple(sorted(c for i, c in enumerate(hand) if i not in group)) if matters else ()
        return Reply(" + ".join(names) or "nothing",
                     tuple((hand[i][0], hand[i][2], l, hand[i][1]) for i, l in plays), 0, left,
                     rng.seed() if texts & USES_LUCK else 0, energy - sum(prices[i] for i in group))

    if rng.random() < RANDOM_SPOT:
        return reply(rng.choice(options[most]))

    def value(option):
        result = play_out(turn, (), option, Chance())
        return -leader(result, turn.locations), sum(max(-10, min(10, o - m)) for m, o in result)
    return max(map(reply, rng.sample(choices, min(TRIES, len(choices)))), key=value)


def beliefs(turn, hands, energy, seed=0):
    """[(probability, Reply)] from a list of possible hands. Each hand gets its own dice."""
    count = Counter(respond(turn, hand, energy, Luck(seed * 100_003 + i)) for i, hand in enumerate(hands))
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
