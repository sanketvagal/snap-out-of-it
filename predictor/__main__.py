"""Guess an opponent's hidden cards: python -m predictor Wong Mystique Morbius"""
import difflib
import sys

import numpy as np

from .decks import load_cards, load_decks
from .models import DeckMatch, next_month, one_hot, training

names = sys.argv[1:]
if not names:
    sys.exit(__doc__)
cards = load_cards()
ids = {name.lower(): card for card, (name, _) in cards.items()}
for name in names:
    if name.lower() not in ids:
        near = difflib.get_close_matches(name.lower(), ids, 1)
        sys.exit(f"Unknown card {name!r}" + (f", did you mean {cards[ids[near[0]]][0]!r}?" if near else ""))

index = {card: i for i, card in enumerate(sorted(cards))}
rows, _ = load_decks(cards)
shown = one_hot([{ids[n.lower()] for n in names}], index)
newest = max(month for month, _, _ in rows)
with np.errstate(all="ignore"):            # numpy on Macs warns about correct results here
    chance = DeckMatch(*training(rows, index, next_month(newest), 2)).predict(shown)[0]
assert np.isfinite(chance).all()
order = sorted(index, key=lambda c: -chance[index[c]])
for card in [c for c in order if not shown[0, index[c]]][:12]:
    print(f"{chance[index[card]]:5.0%}  {cards[card][0]}")
