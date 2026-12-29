from .match4 import BELIEFS, PLAYED, TURN
from .solver import rank, win_chance

NAMES = ("left", "middle", "right")


def show(plays):
    return ", ".join(f"{card} {NAMES[loc]}" for card, loc in plays) or "play nothing"


ranked = rank(TURN, BELIEFS)
print(f"{len(ranked)} different placements checked\n\nTop 5")
for chance, plays in ranked[:5]:
    print(f"  {chance:6.1%}  {show(plays)}")
position = 1 + sum(c > sum(p * win_chance(TURN, PLAYED, r) for p, r in BELIEFS) + 1e-9 for c, _ in ranked)
print(f"\nPlayed: {show(PLAYED)} (rank {position})\n\n{'If they had...':28}{'played':>8}{'best':>8}")
for _, reply in BELIEFS:
    print(f"  {reply.name:26}{win_chance(TURN, PLAYED, reply):8.0%}{win_chance(TURN, ranked[0][1], reply):8.0%}")
