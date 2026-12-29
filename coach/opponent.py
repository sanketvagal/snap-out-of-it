"""Turn a guess at the opponent's hand into what they might play."""
from collections import Counter
from itertools import combinations, product

from .effects import ON_REVEAL
from .engine import LEFT, OPP, Chance, Reply, allows, capacity, leader, place_cost, play_out

RANDOM_SPOT = 0.25      # how often they don't find their best play (my guess)
TRIES = 30              # plays they think about
USES_HAND = {"M.O.D.O.K.", "Blade", "Lady Sif", "Sword Master", "Colleen Wing", "Corvus Glaive", "Gambit",
             "Anti-Polar Magneto", "Devil Dinosaur", "Strong Guy", "Dracula"}


def price(turn, card):
    name, cost, _ = card
    board = [u.text for loc in turn.board[OPP] for u in loc]
    if name == "Death":
        cost -= turn.destroyed
    if "Sera" in board:
        cost = max(cost - 1, min(cost, 1))
    return place_cost(turn, cost)


def respond(turn, hand, energy, rng):
    """What a decent opponent does with hand [(name, cost, power)].

    They spend all the Energy they can, or 1 less, and pick the play that looks best if I
    do nothing.
    """
    room = [capacity(turn, l) - len(turn.board[OPP][l]) for l in range(3)]
    now = play_out(turn, (), Reply("nothing"), Chance())
    spots = []
    for card in hand:
        name, _, power = card
        open_spots = [l for l in range(3) if room[l] > 0 and allows(turn, l, price(turn, card), power)
                      and not (name == "Giganto" and l != LEFT)
                      and not (name == "Crossbones" and now[l][1] <= now[l][0])]
        spots.append([] if name == "The Infinaut" else open_spots)     # assume they played last turn
    options = {}
    for size in range(len(hand) + 1):
        for group in combinations(range(len(hand)), size):
            spent = sum(price(turn, hand[i]) for i in group)
            if spent <= energy:
                for locs in product(*(spots[i] for i in group)):
                    if all(locs.count(l) <= room[l] for l in range(3)):
                        options.setdefault(spent, []).append((group, locs))
    most = max(options)
    choices = options[most] + options.get(most - 1, [])

    def reply(choice):
        group, locs = choice
        plays = sorted(zip(group, locs), key=lambda p: hand[p[0]][1])   # cheap cards first
        names = [hand[i][0] for i, _ in plays]
        texts = set(names) | {u.text for loc in turn.board[OPP] for u in loc}
        left = tuple(sorted(c for i, c in enumerate(hand) if i not in group)) if texts & USES_HAND else ()
        return Reply(" + ".join(names) or "nothing",
                     tuple((hand[i][0], hand[i][2], l, hand[i][1]) for i, l in plays), 0, left,
                     rng.randrange(2 ** 32) if texts & ON_REVEAL.keys() else 0)

    if rng.random() < RANDOM_SPOT:
        return reply(rng.choice(options[most]))

    def value(option):
        result = play_out(turn, (), option, Chance())
        return -leader(result, turn.locations), sum(max(-10, min(10, o - m)) for m, o in result)
    return max(map(reply, rng.sample(choices, min(TRIES, len(choices)))), key=value)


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
