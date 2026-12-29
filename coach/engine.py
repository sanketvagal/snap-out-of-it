"""Rules engine for one final turn (turn 6 or later).

I play cards from the deck in cards.py. The opponent's turn is a Reply: cards that show
up and discards that happen. Their card text is not simulated, except Cosmo, Red Skull
and Morbius. The rules I had to guess are in README.md.
"""
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Dict, FrozenSet, List, Optional, Tuple

from . import locations
from .cards import CARDS, NO_ABILITY, ONGOING

LEFT, MIDDLE, RIGHT = 0, 1, 2
ME, OPP = 0, 1
SLOTS = 4
FLAT_POWER = {"Xandar": 1, "Nidavellir": 5, "Necrosha": -2, "Negative Zone": -3, "Sewer System": -1}


@dataclass(eq=False)
class Unit:
    """A card on the board. Leave Ongoing and location bonuses out of `power`."""
    name: str
    power: int
    cost: Optional[int] = None             # only some locations need it
    revealed: bool = True

    def __post_init__(self):
        if self.cost is None and self.name in CARDS:
            self.cost = CARDS[self.name][0]


@dataclass
class Turn:
    board: List[List[List[Unit]]]          # board[side][location]
    hand: List[str]                        # left to right
    energy: int
    locations: Tuple[str, str, str] = ("Ruins", "Ruins", "Ruins")
    discarded: List[str] = field(default_factory=list)       # my cards, all game
    destroyed: int = 0                     # cards destroyed all game, both sides (Death)
    opp_discards: int = 0                  # feeds Morbius
    last_turn: Tuple[int, ...] = ()        # locations I played at last turn
    used: FrozenSet[Tuple[int, int]] = frozenset()  # (side, location) one-time effects already spent
    hand_cost: Dict[str, int] = field(default_factory=dict)   # e.g. {"Hela": -1}
    hand_power: Dict[str, int] = field(default_factory=dict)  # e.g. {"Death": 2}
    number: int = 6

    def __post_init__(self):
        if self.number < 6:
            raise ValueError("Only turn 6 or later is supported")
        for name in self.locations:
            locations.check(name)
        for name in list(self.hand) + list(self.discarded):
            if name not in CARDS:
                raise ValueError(f"{name!r} is not a supported card")


@dataclass(frozen=True)
class Reply:
    """What the opponent does this turn. cards: (name, power, location[, cost])."""
    name: str
    cards: Tuple[tuple, ...] = ()
    discards: int = 0


class Chance:
    """Replays one path through the random choices, recording how wide each was."""

    def __init__(self, path=()):
        self.path, self.widths = path, []

    def pick(self, options):
        options = list(options)
        if len(options) == 1:
            return options[0]
        i = len(self.widths)
        self.widths.append(len(options))
        return options[self.path[i] if i < len(self.path) else 0]


def outcomes(run):
    """Yield (probability, result) for every way the random choices can go."""
    stack = [[]]
    while stack:
        path = stack.pop()
        chance = Chance(path)
        result = run(chance)
        prob = 1.0
        for width in chance.widths:
            prob /= width
        yield prob, result
        taken = path + [0] * (len(chance.widths) - len(path))
        for i in range(len(path), len(taken)):
            stack.extend(taken[:i] + [k] for k in range(1, chance.widths[i]))


def capacity(turn, loc):
    return 1 if turn.locations[loc] == "The Space Throne" else SLOTS


def cost(turn, name, destroyed=None):
    value = CARDS[name][0] + turn.hand_cost.get(name, 0)
    if name == "Death":
        value -= turn.destroyed if destroyed is None else destroyed
    return place_cost(turn, value)


def place_cost(turn, value):
    """A card's cost after the locations have changed it."""
    value = printed = max(value, 0)
    for place in turn.locations:
        if (place == "Elysium" or (place == "Titan" and printed == 6)
                or (place == "Utopia" and printed in (3, 4)) or (place == "Round Table" and printed >= 4)):
            value -= 1
    return max(value, 0)


def can_play(turn, name, loc):
    """solver.py checks Energy, open spots and Morag."""
    if name == "The Infinaut" and turn.last_turn:
        return False
    if turn.locations[loc] == "Brooklyn Bridge" and loc in turn.last_turn:
        return False
    return allows(turn, loc, cost(turn, name), CARDS[name][1] + turn.hand_power.get(name, 0))


def allows(turn, loc, price, power):
    """Can either player put a card with this cost and Power here?"""
    place = turn.locations[loc]
    if "Eternals' Ark" in turn.locations and place != "Eternals' Ark":
        return False
    return not (
        place in ("Sanctum Sanctorum", "Flooded", "Kyln")
        or (place == "The Vault" and turn.number == 6)
        or (place == "Pit of Exile" and power >= 10)
        or (place == "Hellfire Club" and price == 1)
        or (place == "The Big House" and price >= 4)
        or (place == "Crimson Cosmos" and price <= 3))


class Game:
    """One playthrough of the turn. Changes its own copy of the board."""

    def __init__(self, turn, chance):
        self.turn, self.chance = turn, chance
        self.board = [[[Unit(u.name, u.power, u.cost) for u in loc] for loc in side] for side in turn.board]
        self.hand, self.pile = list(turn.hand), list(turn.discarded)
        self.hand_power = dict(turn.hand_power)
        self.destroyed, self.opp_discards = turn.destroyed, turn.opp_discards
        self.used = set(turn.used)
        for side in (ME, OPP):
            for loc in range(3):
                if len(self.board[side][loc]) >= SLOTS:
                    self.used.add((side, loc))   # a full Clubhouse was already used

    # --- basics ---
    def place(self, loc):
        return self.turn.locations[loc]

    def room(self, side, loc):
        return len(self.board[side][loc]) < capacity(self.turn, loc)

    def seen(self, side, loc):
        return [u for u in self.board[side][loc] if u.revealed]

    def everyone(self, side):
        return [(loc, u) for loc in range(3) for u in self.seen(side, loc)]

    def cost(self, name):
        return cost(self.turn, name, self.destroyed)

    def power(self, name):
        return CARDS[name][1] + self.hand_power.get(name, 0)

    def ongoing_times(self, loc):
        return {"Deep Space": 0, "Isle of Silence": 0, "Onslaught's Citadel": 2}.get(self.place(loc), 1)

    # --- actions ---
    def discard(self, options):
        """Discard one of these hand positions at random. Returns the card's name."""
        options = list(options)
        if not options or "Tokyo 2099" in self.turn.locations:
            return None
        name = self.hand.pop(self.chance.pick(options))
        self.pile.append(name)
        return name

    def discard_highest(self, value):
        if self.hand:
            top = max(map(value, self.hand))
            self.discard(i for i, c in enumerate(self.hand) if value(c) == top)

    def revive(self, name, loc):
        self.pile.remove(name)
        self.board[ME][loc].append(Unit(name, self.power(name)))
        self.filled(ME, loc)

    def destroy(self, side, loc, unit):
        if self.place(loc) != "Wakanda" and unit in self.board[side][loc]:
            self.board[side][loc].remove(unit)
            self.destroyed += 1

    def move(self, side, loc, unit, to):
        if self.place(loc) == "Island Prison" or not self.room(side, to):
            return
        self.board[side][loc].remove(unit)
        self.board[side][to].append(unit)
        unit.power += {"Fisk Tower": -4, "K'un-Lun": 2}.get(self.place(to), 0)
        self.filled(side, to)

    def elsewhere(self, side, loc):
        return [l for l in range(3) if l != loc and self.room(side, l)]

    def once(self, side, loc):
        if (side, loc) in self.used:
            return False
        self.used.add((side, loc))
        return True

    def filled(self, side, loc):
        if len(self.seen(side, loc)) < SLOTS:
            return
        if self.place(loc) == "Clubhouse" and self.once(side, loc):
            for other, unit in self.everyone(side):
                if other != loc:
                    unit.power += 1
        elif self.place(loc) == "Our Lady of Saints":
            self.board[side][loc] = [Unit("Symbiote", sum(u.power for u in self.board[side][loc]))]

    # --- revealing ---
    def on_reveal(self, name, loc):
        if name == "Blade":
            self.discard([len(self.hand) - 1] if self.hand else [])
        elif name == "Sword Master":
            self.discard_highest(self.power)
        elif name == "Lady Sif":
            self.discard_highest(self.cost)
        elif name == "Gambit":
            enemies = self.everyone(OPP)
            if self.discard(range(len(self.hand))) and enemies:
                self.destroy(OPP, *self.chance.pick(enemies))
        elif name == "Ghost Rider":
            if self.pile and self.room(ME, loc):
                self.revive(self.chance.pick(self.pile), loc)
        elif name == "Hela":
            by_cost = defaultdict(list)
            for card in self.pile:
                by_cost[self.cost(card)].append(card)
            for price in sorted(by_cost):
                card = self.chance.pick(by_cost[price])
                open_spots = [l for l in range(3) if self.room(ME, l)]
                if open_spots:
                    self.revive(card, self.chance.pick(open_spots))

    def reveal(self, side, loc, unit, played_here):
        place = self.place(loc)
        unit.revealed = True
        if place == "Proscenium" or (place == "Josie's" and played_here >= 2):
            unit.power += 2
        self.filled(side, loc)
        if side == ME and place not in ("Knowhere", "Deep Space"):
            for _ in range(2 if place == "Kamar-Taj" else 1):
                blocked = self.ongoing_times(loc) and any(
                    u.name == "Cosmo" for s in (ME, OPP) for u in self.seen(s, loc))
                if not blocked:
                    self.on_reveal(unit.name, loc)
        if unit in self.board[side][loc]:
            self.after_play(side, loc, unit)

    def after_play(self, side, loc, unit):
        place = self.place(loc)
        if place in ("Altar of Death", "Death's Domain") or (place == "Vormir" and self.once(side, loc)):
            self.destroy(side, loc, unit)
        elif place == "Danger Room" and self.chance.pick(range(4)) == 0:
            self.destroy(side, loc, unit)
        elif place == "Shuri's Lab":
            unit.power *= 2
        elif place == "Quantum Realm":
            unit.power = 2
        elif place == "Luke's Bar":
            self.board[side][loc].remove(unit)
            if side == ME:
                self.hand.append(unit.name)
        elif place == "Cloning Vats" and side == ME:
            self.hand.append(unit.name)
        elif place == "Bar Sinister":
            while self.room(side, loc):
                self.board[side][loc].append(Unit(unit.name, unit.power, unit.cost))
        elif place == "Crimson Citadel" and self.once(side, loc):
            enemies = self.everyone(1 - side)
            if enemies:
                self.chance.pick(enemies)[1].power -= 2
                unit.power += 2
        elif place == "Castle Zemo" and self.once(side, loc):
            if self.room(1 - side, loc):
                self.board[side][loc].remove(unit)
                self.board[1 - side][loc].append(unit)
        elif place == "Sinister London":
            spots = self.elsewhere(side, loc)
            if spots:
                to = self.chance.pick(spots)
                self.board[side][to].append(Unit(unit.name, unit.power, unit.cost))
                self.filled(side, to)
        elif place == "Spider Island" or (place == "Aunt May's" and self.once(side, loc)):
            unit.power += 3 if place == "Aunt May's" else 0
            spots = self.elsewhere(side, loc)
            if spots:
                self.move(side, loc, unit, self.chance.pick(spots))
        for to in range(3):
            if (self.place(to) == "Asteroid M" and to != loc and unit in self.board[side][loc]
                    and self.known_cost(unit) in (3, 4)):
                self.move(side, loc, unit, to)
                break

    # --- end of turn and end of game ---
    def end_of_turn(self):
        for loc, place in enumerate(self.turn.locations):
            here = self.board[ME][loc] + self.board[OPP][loc]
            shown = dict(zip(here, sum(self.powers(loc), [])))
            if place == "Muir Island" or place == "Jotunheim":
                for unit in here:
                    unit.power += 1 if place == "Muir Island" else -1
            elif place == "Boardwalk":
                for unit in here:
                    unit.power += shown[unit] == min(shown.values())
            elif place == "Madripoor" and here:
                top = max(map(self.known_cost, here))
                for unit in here:
                    unit.power += 2 * (self.known_cost(unit) == top)
            elif place == "Warrior Falls" and len(here) > 1:
                for side in (ME, OPP):
                    for unit in list(self.board[side][loc]):
                        if shown[unit] == min(shown.values()):
                            self.destroy(side, loc, unit)
            elif place == "Yggdrasil":
                other = self.chance.pick([l for l in range(3) if l != loc])
                for unit in self.board[ME][other] + self.board[OPP][other]:
                    unit.power += 1
            elif place == "Great Web":
                side = self.chance.pick((ME, OPP))
                movable = [(l, u) for l, u in self.everyone(side) if l != loc and self.place(l) != "Island Prison"]
                if movable and self.room(side, loc):
                    start, unit = self.chance.pick(movable)
                    self.move(side, start, unit, loc)
            elif place == "Ta Lo" and self.hand:
                name = self.chance.pick(self.hand)
                self.hand_power[name] = self.hand_power.get(name, 0) + 1
        for _ in range(self.hand.count("Black Cat")):
            self.discard([self.hand.index("Black Cat")])

    def end_of_game(self):
        for loc, unit in self.everyone(ME):
            if unit.name == "Dracula" and self.place(loc) != "Deep Space":
                eaten = self.discard(range(len(self.hand)))
                if eaten:
                    unit.power += self.power(eaten)

    # --- scoring ---
    def known_cost(self, unit):
        if unit.cost is None:
            raise ValueError(f"These locations need the cost of {unit.name}")
        return unit.cost

    def powers(self, loc):
        """Shown Power of each revealed card here: [mine, theirs]."""
        place, times = self.place(loc), self.ongoing_times(loc)
        rows = []
        for side in (ME, OPP):
            here = self.seen(side, loc)
            bonus = FLAT_POWER.get(place, 0) + 2 * times * sum(
                u.name == "Red Skull" for u in self.seen(1 - side, loc))
            if place == "Atlantis" and len(here) == 1:
                bonus += 5
            elif place == "Smithsonian Museum":
                bonus += sum(u.name in ONGOING for u in here)
            row = []
            for unit in here:
                power = unit.power + bonus
                if side == OPP and unit.name == "Morbius":
                    power += 2 * times * self.opp_discards
                if place == "Lake Hellas" and self.known_cost(unit) == 1:
                    power += 2
                elif place == "Washington D.C." and unit.name in NO_ABILITY:
                    power += 3
                row.append(power)
            rows.append(row)
        both = rows[ME] + rows[OPP]
        if both and place in ("Monster Metropolis", "Throne Room"):
            top = max(both)
            rows = [[(p + 3 if place == "Monster Metropolis" else 2 * p) if p == top else p for p in row]
                    for row in rows]
        elif both and place == "Throne of Doom":
            costs = [[self.known_cost(u) for u in self.seen(side, loc)] for side in (ME, OPP)]
            top = max(costs[ME] + costs[OPP])
            rows = [[p + 5 * (c == top) for p, c in zip(row, line)] for row, line in zip(rows, costs)]
        return rows

    def totals(self):
        rows = [self.powers(loc) for loc in range(3)]
        base = [[sum(side) for side in row] for row in rows]
        for loc, place in enumerate(self.turn.locations):
            mine, theirs = len(rows[loc][ME]), len(rows[loc][OPP])
            if place == "Mojoworld" and mine != theirs:
                base[loc][ME if mine > theirs else OPP] += 100
        final = [list(b) for b in base]
        for loc, place in enumerate(self.turn.locations):
            for other in range(3):
                if other == loc:
                    continue
                if place == "The Nexus":
                    for side in (ME, OPP):
                        final[other][side] += base[loc][side]
                elif place == "Baxter Building" or (place == "Crown City" and abs(other - loc) == 1):
                    if base[loc][ME] != base[loc][OPP]:
                        final[other][ME if base[loc][ME] > base[loc][OPP] else OPP] += 4
        return [tuple(f) for f in final]


def leader(result, places):
    """1 if I am winning, -1 if they are, 0 if it is a true tie."""
    counted = [(m, o, place) for (m, o), place in zip(result, places) if place != "Cancun"]
    won = sum(((m > o) - (m < o)) * (-1 if place == "Bar With No Name" else 1) for m, o, place in counted)
    margin = won or sum(m - o for m, o, _ in counted)
    return (margin > 0) - (margin < 0)


def cushion(result, places):
    """My lead at my second safest location, because two locations win the game."""
    leads = sorted((m - o) * (-1 if place == "Bar With No Name" else 1)
                   for (m, o), place in zip(result, places) if place != "Cancun")
    return leads[-2] if len(leads) > 1 else leads[0]


def play_out(turn, plays, reply, chance):
    """Resolve the whole turn. Returns [(mine, theirs)] per location."""
    return resolve(turn, plays, reply, chance).totals()


def resolve(turn, plays, reply, chance, last=True):
    """The finished Game. last=False stops before end of game effects."""
    game = Game(turn, chance)
    ahead = leader(game.totals(), turn.locations)      # whoever is winning reveals first
    queue = {ME: [], OPP: []}
    for name, loc in plays:                            # cards leave the hand before any reveal
        game.hand.remove(name)
        unit = Unit(name, game.power(name), cost(turn, name), revealed=False)
        game.board[ME][loc].append(unit)
        queue[ME].append((loc, unit))
    for name, power, loc, *price in reply.cards:
        if game.room(OPP, loc):
            unit = Unit(name, power, price[0] if price else None, revealed=False)
            game.board[OPP][loc].append(unit)
            queue[OPP].append((loc, unit))

    first = {1: ME, -1: OPP}.get(ahead)
    if first is None:
        first = chance.pick((ME, OPP)) if queue[ME] and queue[OPP] else ME
    for side in (first, 1 - first):
        for loc, unit in queue[side]:
            if unit in game.board[side][loc]:
                game.reveal(side, loc, unit, sum(l == loc for l, _ in queue[side]))
        if side == OPP:
            game.opp_discards += reply.discards
    game.end_of_turn()
    if last:
        game.end_of_game()
    return game
