"""Train on decks before August 2026, tune on August, test on September and October.

    python -m predictor.evaluate
"""
import random
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from .decks import load_cards, load_decks
from .models import Archetypes, DeckMatch, Pairs, Popularity, one_hot, training
from .neural import Both, Neural

TUNE, TEST = "2026-08", "2026-09"


def shown_by(deck, cost, turns, rng):
    """Cards a simple player has played after `turns` turns: draw, then spend the most Energy."""
    pile = sorted(deck)
    rng.shuffle(pile)
    hand, shown = pile[:3], []
    for turn in range(1, turns + 1):
        hand.append(pile[2 + turn])
        energy = turn
        for card in sorted(hand, key=lambda c: (-cost[c], rng.random())):
            if cost[card] <= energy:
                energy -= cost[card]
                hand.remove(card)
                shown.append(card)
    return shown


def measure(chance, truth, shown):
    """Per query: share of the hidden cards among our top guesses, and log loss."""
    n = (12 - shown.sum(1)).astype(int)
    order = np.argsort(-np.where(shown > 0, -1, chance), axis=1)
    hits = np.array([truth[i, order[i, :n[i]]].sum() / n[i] for i in range(len(n))])
    p = np.clip(chance, 1e-6, 1 - 1e-6)
    loss = -np.where(shown > 0, 0, truth * np.log(p) + (1 - truth) * np.log(1 - p)).sum(1)
    return hits, loss


MODELS = {
    "Popularity": (Popularity, [()]),
    "Archetypes": (Archetypes, [(40,), (80,), (160,)]),
    "Pairs": (Pairs, [(2,), (10,), (40,)]),
    "DeckMatch": (DeckMatch, [(swap, doubt) for swap in (0.1, 0.2, 0.3, 0.45) for doubt in (0.02, 0.05, 0.1, 0.2)]),
}


class Data:
    def __init__(self):
        self.cards = load_cards()
        self.cost = {c: price for c, (_, price) in self.cards.items()}
        self.index = {c: i for i, c in enumerate(sorted(self.cards))}
        self.rows, _ = load_decks(self.cards)

    def training(self, before, half_life):
        return training(self.rows, self.index, before, half_life)

    def questions(self, decks, turns, seed=1):
        rng = random.Random(seed)
        shown = [shown_by(d, self.cost, turns, rng) for d in decks]
        return one_hot(shown, self.index), one_hot(decks, self.index)


def tune(name):
    """Best (half life, options) for one model on the August decks."""
    data = Data()
    decks = sorted({d for m, d, _ in data.rows if m == TUNE}, key=sorted)
    asked = [data.questions(decks, t) for t in (3, 5)]
    build, options = MODELS[name]
    tried = []
    for half_life in (0.5, 1, 2, 4, 8):
        past = data.training(TUNE, half_life)
        for option in options:
            model = build(*past, *option)
            loss = np.mean([measure(model.predict(s), t, s)[1].mean() for s, t in asked])
            tried.append((loss, half_life, option))
    return min(tried)[1:]


def main():
    with ProcessPoolExecutor(4) as pool:
        best = dict(zip(MODELS, pool.map(tune, MODELS)))
    for name, (half_life, option) in best.items():
        print(f"tuned {name}: half life {half_life} months, options {option}")
    data = Data()
    rows, index = data.rows, data.index

    test = sorted({d for m, d, _ in rows if m >= TEST}, key=sorted)
    old = one_hot(sorted({d for m, d, _ in rows if m < TEST}, key=sorted), index)
    closest = (one_hot(test, index) @ old.T).max(1)      # cards shared with the nearest known deck
    new = closest < 12
    print(f"\n{len(test)} test decks, {new.sum()} of them never seen in training")
    print(f"\n{'':12}" + "".join(f"{'turn ' + str(t):>16}" for t in (2, 3, 4, 5)) + f"{'turn 5, new':>16}")
    sets = {t: data.questions(test, t, seed=t) for t in (2, 3, 4, 5)}
    print(f"{'cards shown':12}" + "".join(f"{s.sum(1).mean():16.1f}" for s, _ in sets.values()))
    models = {name: MODELS[name][0](*data.training(TEST, half_life), *option) for name, (half_life, option) in best.items()}
    past = data.training(TEST, 2)          # the network was tuned on August by hand, see neural.py
    models["Neural"] = Neural(*past)
    models["Both"] = Both(*past, models["Neural"])
    by_name, chances = {}, {}
    for name, model in models.items():
        line = ""
        for shown, truth in sets.values():
            chance = model.predict(shown)
            hits, loss = measure(chance, truth, shown)
            line += f"{hits.mean():9.1%}{loss.mean():7.1f}"
        line += f"{hits[new].mean():9.1%}{loss[new].mean():7.1f}"
        print(f"{name:12}{line}")
        by_name[name], chances[name] = hits, chance
    print("(share of hidden cards guessed, then log loss: lower is better)")

    print("\nTurn 5, by how close the nearest known deck is:")
    for label, pick in [("same 12", closest == 12), ("11 of 12", closest == 11), ("10 of 12", closest == 10),
                        ("8 or 9", (closest >= 8) & (closest < 10)), ("7 or fewer", closest < 8)]:
        print(f"  {label:11}{pick.sum():6} decks  " + "  ".join(f"{n} {h[pick].mean():.1%}" for n, h in by_name.items()))
    draw = np.random.default_rng(0).integers(0, len(test), (2000, len(test)))
    for better, rival in (("DeckMatch", "Pairs"), ("DeckMatch", "Archetypes"), ("DeckMatch", "Neural"), ("Both", "DeckMatch")):
        gap = (by_name[better] - by_name[rival])[draw].mean(1)
        print(f"  {better} beats {rival} by {gap.mean():.1%} (95% range {np.percentile(gap, 2.5):.1%} to {np.percentile(gap, 97.5):.1%})")

    print("\nDoes DeckMatch mean what it says? After turn 5:")
    hidden, chance = shown == 0, chances["DeckMatch"]
    for low, high in [(0, .05), (.05, .2), (.2, .4), (.4, .6), (.6, .8), (.8, .9), (.9, 1)]:
        pick = hidden & (chance >= low) & (chance < high)
        if pick.any():
            print(f"  says {low:4.0%} to {high:4.0%}: right {truth[pick].mean():6.1%} of {pick.sum()} guesses")


if __name__ == "__main__":
    main()
