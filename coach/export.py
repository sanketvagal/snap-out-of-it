"""Write the files the website uses.

    python -m coach.export rules           card and location lists
    python -m coach.export match           the lost turn (needs numpy and the Kaggle files)
    python -m coach.export check [cases]   random turns to compare the two engines on
"""
import json
import random
import sys
from pathlib import Path

from . import locations, match4
from .cards import CARDS, NO_ABILITY, ONGOING
from .effects import ON_REVEAL
from .engine import ME, OPP, Reply, Turn, Unit, capacity, outcomes, play_out
from .solver import legal_plays

WEB = Path(__file__).resolve().parent.parent / "web"


def write(path, data):
    path = WEB / path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf8")
    print(f"{path.relative_to(WEB.parent)}: {path.stat().st_size / 1000:.0f} KB")


def unit(u):
    return {"name": u.name, "power": u.power, "cost": u.cost, "text": u.text, "base": u.base}


def turn_json(t):
    return {"board": [[[unit(u) for u in loc] for loc in side] for side in t.board], "hand": t.hand,
            "energy": t.energy, "locations": t.locations, "discarded": t.discarded, "destroyed": t.destroyed,
            "destroyedPower": t.destroyed_power, "oppDiscards": t.opp_discards, "oppDiscarded": t.opp_discarded,
            "oppLast": t.opp_last, "lastTurn": t.last_turn, "used": sorted(t.used), "handCost": t.hand_cost,
            "handPower": t.hand_power, "number": t.number}


def reply_json(r):
    return {"name": r.name, "cards": r.cards, "discards": r.discards, "hand": r.hand, "seed": r.seed}


def rules():
    write("src/data/rules.json", {
        "cards": CARDS, "ongoing": sorted(ONGOING), "noAbility": sorted(NO_ABILITY),
        "active": sorted(locations.ACTIVE), "done": sorted(locations.DONE), "unsupported": locations.UNSUPPORTED})


def match(hands=1000):
    from .opponent import Predictor, beliefs
    found = beliefs(match4.TURN, Predictor().hands(match4.SHOWN, match4.HAND_SIZE, hands), 6, random.Random(0))
    write("src/data/match4.json", {
        "turn": turn_json(match4.TURN), "played": match4.PLAYED, "reply": reply_json(match4.ACTUAL_REPLY),
        "beliefs": [[p, reply_json(r)] for p, r in found]})


def random_case(rng):
    """A turn with random cards and locations. It doesn't have to be likely, only legal."""
    texts = sorted(set(ON_REVEAL) | ONGOING | {"Isca the Unbeaten", "Adam Warlock", "Attuma", "Dracula", "Swarm",
                                               "Apocalypse", "Weapon H", "Proxima Midnight", "Hulk"})
    places = sorted(locations.ACTIVE)
    trio = [rng.choice(places) if rng.random() < 0.6 else "Ruins" for _ in range(3)]
    deck = rng.sample(sorted(CARDS), 12)

    def held(count):
        return [(rng.choice(texts), rng.randint(1, 6), rng.randint(0, 12)) for _ in range(count)]

    t = Turn([[[], [], []], [[], [], []]], deck[:rng.randint(0, 4)], rng.randint(3, 7), tuple(trio),
             discarded=deck[4:4 + rng.randint(0, 3)], destroyed=rng.randint(0, 5), destroyed_power=rng.randint(0, 30),
             opp_discards=rng.randint(0, 4), opp_discarded=held(rng.randint(0, 3)),
             last_turn=tuple(rng.sample(range(3), rng.randint(0, 2))),
             used=frozenset((s, l) for s in (ME, OPP) for l in range(3) if rng.random() < 0.2),
             hand_power={deck[0]: 2} if rng.random() < 0.2 else {}, number=rng.choice([6, 6, 7]))
    for name in deck[7:7 + rng.randint(0, 5)]:
        loc = rng.randrange(3)
        if len(t.board[ME][loc]) < capacity(t, loc):
            t.board[ME][loc].append(Unit(name, CARDS[name][1] + rng.choice([0, 0, 3])))
    for name, price, power in held(rng.randint(0, 7)):
        loc = rng.randrange(3)
        if len(t.board[OPP][loc]) < capacity(t, loc):
            t.board[OPP][loc].append(Unit(name, power, price))
            t.opp_last = name if rng.random() < 0.5 else t.opp_last
    cards = tuple((name, power, rng.randrange(3), price) for name, price, power in held(rng.randint(0, 3)))
    reply = Reply("check", cards, rng.choice([0, 0, 2]), tuple(held(rng.randint(0, 5))), rng.randrange(2 ** 32))
    return t, rng.choice(list(legal_plays(t))), reply


def check(cases=300):
    rng, out = random.Random(cases), []
    while len(out) < cases:
        t, plays, reply = random_case(rng)
        ends = [(p, r) for p, r in outcomes(lambda c: play_out(t, plays, reply, c))]
        if len(ends) <= 60:                # keeps the file small
            out.append({"turn": turn_json(t), "plays": plays, "reply": reply_json(reply), "ends": ends,
                        "legal": sum(1 for _ in legal_plays(t))})
    write("tests/cases.json", out)


if __name__ == "__main__":
    job, *count = sys.argv[1:] or ["help"]
    if job not in ("rules", "match", "check"):
        sys.exit(__doc__)
    {"rules": rules, "match": match, "check": check}[job](*map(int, count))
