"""python -m coach            uses my hand-written guesses
python -m coach --predict  uses the deck predictor (needs numpy and the Kaggle files)
"""
import random
import sys

from .match4 import BELIEFS, HAND_SIZE, PLAYED, SHOWN, TURN
from .solver import rank, win_chance

NAMES = ("left", "middle", "right")


def show(plays):
    return ", ".join(f"{card} {NAMES[loc]}" for card, loc in plays) or "play nothing"


if "--predict" in sys.argv:
    from .opponent import Predictor, beliefs
    BELIEFS = beliefs(TURN, Predictor().hands(SHOWN, HAND_SIZE, 1000), 6, random.Random(0))
ranked = rank(TURN, BELIEFS, quick=len(BELIEFS))      # try every play on every reply
print(f"{len(ranked)} placements ranked\n\nTop 5")
for chance, plays in ranked[:5]:
    print(f"  {chance:6.1%}  {show(plays)}")
best = ranked[0][1]
position = next(i for i, (_, plays) in enumerate(ranked, 1) if sorted(plays) == sorted(PLAYED))
print(f"\nPlayed: {show(PLAYED)} (rank {position})")
hurt = [(p, reply, win_chance(TURN, PLAYED, reply), win_chance(TURN, best, reply)) for p, reply in BELIEFS]
hurt = sorted((h for h in hurt if h[2] < 1), key=lambda h: h[0] * (h[2] - 1))
print(f"\n{'Replies that beat it':38}{'played':>8}{'best':>8}")
for _, reply, played, top in hurt[:8]:
    spots = "/".join(dict.fromkeys(NAMES[c[2]] for c in reply.cards))
    print(f"  {(reply.name + ', ' + spots)[:35]:36}{played:8.0%}{top:8.0%}")
