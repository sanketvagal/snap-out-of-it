"""Rules engine for one final turn (turn 6 or later).

I play cards from the deck in cards.py. The opponent's turn is a Reply: cards that show
up and discards that happen. effects.py has their On Reveal texts, and the Ongoing ones are
here. The rules I had to guess are in README.md.
"""
from dataclasses import dataclass, field
from itertools import combinations
from typing import Dict, FrozenSet, List, Optional, Tuple

from . import locations
from .cards import CARDS, NO_ABILITY, ONGOING
from .luck import Luck

LEFT, MIDDLE, RIGHT = 0, 1, 2
ME, OPP = 0, 1
SLOTS, HAND_LIMIT = 4, 7
TEAM_BOOSTS = {"Blue Marvel", "Ka-Zar", "Patriot", "Captain America"}
SELF_BOOSTS = {"Morbius", "Knull", "Devil Dinosaur", "Punisher", "Strong Guy", "Namor", "Ant Man", "Lizard"}
FLAT_POWER = {"Xandar": 1, "Nidavellir": 5, "Necrosha": -2, "Negative Zone": -3, "Sewer System": -1}


@dataclass(eq=False)
class Unit:
    """A card on the board. Leave Ongoing and location bonuses out of `power`."""
    name: str
    power: int
    cost: Optional[int] = None             # only some locations need it
    revealed: bool = True
    text: Optional[str] = None             # whose text it has: Mystique can have Wong's, "" is none
    base: Optional[int] = None             # Power before any changes

    def __post_init__(self):
        if self.text is None:
            self.text = self.name
        if self.base is None:
            self.base = CARDS[self.name][1] if self.name in CARDS else self.power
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
    destroyed_power: int = 0               # total Power of those cards (Knull)
    discards: Optional[int] = None         # how often I discarded, for Morbius (default: my pile)
    opp_discards: int = 0
    opp_discarded: List[tuple] = field(default_factory=list)  # (name, cost, power)
    last: Optional[str] = None             # the last card I played (Mystique, Absorbing Man)
    opp_last: Optional[str] = None         # the last card they played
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
                raise ValueError(f"{name!r} is not a released card")
        if self.discards is None:
            self.discards = len(self.discarded)


@dataclass(frozen=True)
class Reply:
    """What the opponent does this turn. cards: (name, power, location[, cost]).

    hand is what they still hold: (name, cost, power). discards adds extra discards by hand.
    """
    name: str
    cards: Tuple[tuple, ...] = ()
    discards: int = 0
    hand: Tuple[tuple, ...] = ()
    seed: int = 0                          # decides their random effects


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


def held(turn, name):
    """One of my cards, the way the engine keeps cards in hand: (name, cost, power)."""
    return name, CARDS[name][0] + turn.hand_cost.get(name, 0), CARDS[name][1] + turn.hand_power.get(name, 0)


def cost(turn, name):
    """What one of my cards costs right now."""
    return price(turn, ME, held(turn, name), turn.destroyed)


def price(turn, side, card, destroyed):
    """What a card in hand costs, after card text and locations."""
    name, value, _ = card
    if name == "Death":
        value -= destroyed
    if any(u.text == "Sera" for loc in turn.board[side] for u in loc):
        value = max(value - 1, min(value, 1))
    return place_cost(turn, value)


def place_cost(turn, value):
    """A card's cost after the locations have changed it."""
    value = printed = max(value, 0)
    for place in turn.locations:
        if (place == "Elysium" or (place == "Titan" and printed == 6)
                or (place == "Utopia" and printed in (3, 4)) or (place == "Round Table" and printed >= 4)):
            value -= 1
    return max(value, 0)


def spots(turn, side, card):
    """Locations with room where this card can be played. solver.py checks Energy and Morag."""
    name, _, power = card
    if name == "The Infinaut" and (side == OPP or turn.last_turn):   # assume they played last turn
        return []
    found = [l for l in range(3) if len(turn.board[side][l]) < capacity(turn, l)
             and allows(turn, l, price(turn, side, card, turn.destroyed), power)
             and not (name == "Giganto" and l != LEFT)
             and not (side == ME and turn.locations[l] == "Brooklyn Bridge" and l in turn.last_turn)]
    if name == "Crossbones" and found:
        now = Game(turn, Chance()).totals()
        found = [l for l in found if now[l][side] > now[l][1 - side]]
    return found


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

    def __init__(self, turn, chance, reply=Reply("nothing")):
        self.turn, self.chance, self.luck = turn, chance, Luck(reply.seed)
        self.board = [[[Unit(u.name, u.power, u.cost, True, u.text, u.base) for u in loc] for loc in side]
                      for side in turn.board]
        self.hands = [[held(turn, c) for c in turn.hand], list(reply.hand)]      # (name, cost, power)
        self.piles = [[held(turn, c) for c in turn.discarded], list(turn.opp_discarded)]
        self.discards = [turn.discards, turn.opp_discards]
        self.last = [next((u for loc in self.board[side] for u in loc if u.name == name), None)
                     for side, name in ((ME, turn.last), (OPP, turn.opp_last))]
        self.gone = set()
        self.destroyed, self.destroyed_power = turn.destroyed, turn.destroyed_power
        self.used = set(turn.used)
        for side in (ME, OPP):
            for loc in range(3):
                if len(self.board[side][loc]) >= SLOTS:
                    self.used.add((side, loc))   # a full Clubhouse was already used

    # --- basics ---
    def place(self, loc):
        return self.turn.locations[loc]

    def room(self, side, loc):
        return loc not in self.gone and len(self.board[side][loc]) < capacity(self.turn, loc)

    def seen(self, side, loc):
        return [u for u in self.board[side][loc] if u.revealed]

    def everyone(self, side):
        return [(loc, u) for loc in range(3) for u in self.seen(side, loc)]

    def cost(self, side, card):
        return price(self.turn, side, card, self.destroyed)

    def pick(self, side, options):
        """A random choice made by one side's card."""
        return self.chance.pick(options) if side == ME else self.luck.choice(options)

    def pick_some(self, side, options, count):
        options = list(options)
        count = min(count, len(options))
        if side == OPP:
            return self.luck.sample(options, count)
        return self.chance.pick(combinations(options, count)) if count else ()

    def ongoing_times(self, side, loc, unit=None):
        """How often this card's Ongoing applies here."""
        times = {"Deep Space": 0, "Isle of Silence": 0, "Onslaught's Citadel": 2}.get(self.place(loc), 1)
        return times * (1 + sum(u.text == "Onslaught" for u in self.seen(side, loc) if u is not unit))

    def ongoing(self, text, side, loc):
        """How often this Ongoing applies here in total, for one side."""
        times = 0
        for unit in self.board[side][loc]:
            if unit.text == text and unit.revealed:
                times += self.ongoing_times(side, loc, unit)
        return times

    def ongoing_anywhere(self, text, side):
        return self.ongoing(text, side, 0) + self.ongoing(text, side, 1) + self.ongoing(text, side, 2)

    def is_ongoing(self, unit):
        return unit.text in ONGOING

    def shown(self, side, loc):
        return list(zip(self.seen(side, loc), self.powers(loc)[side]))

    # --- actions ---
    def discard(self, side, index):
        """Discard one card from hand. False if nothing can be discarded."""
        if "Tokyo 2099" in self.turn.locations:
            return False
        hand = self.hands[side]
        name, value, power = card = hand.pop(index)
        self.discards[side] += 1
        open_spots = [l for l in range(3) if self.room(side, l)]
        if name == "Apocalypse":
            hand.append((name, value, power + 4))
        elif name == "Weapon H":
            hand.append((name, max(value - 2, 0), power))
        elif name == "Proxima Midnight" and open_spots:
            self.add(side, min(open_spots, key=lambda l: sum(self.powers(l)[side])), name, power, value)
        else:
            self.piles[side].append(card)
            if name == "Swarm":
                hand += [(name, 0, power)] * min(2, HAND_LIMIT - len(hand))
        return True

    def destroy(self, side, loc, unit):
        safe = self.place(loc) == "Wakanda" or any(self.ongoing("Armor", s, loc) for s in (ME, OPP))
        if not safe and unit in self.board[side][loc]:
            self.board[side][loc].remove(unit)
            self.destroyed += 1
            self.destroyed_power += unit.power

    def add(self, side, loc, name, power, cost=1, text=None):
        """Put a card here without revealing it from hand, so its On Reveal doesn't happen."""
        if self.room(side, loc):
            self.board[side][loc].append(Unit(name, power, cost, True, text))
            self.filled(side, loc)

    def draw(self, side, unit):
        """Put a copy of a card into hand, at its printed cost and Power."""
        if len(self.hands[side]) < HAND_LIMIT:
            self.hands[side].append((unit.name, *CARDS.get(unit.name, (unit.cost or 0, unit.base))))

    def move(self, side, loc, unit, to):
        if self.place(loc) == "Island Prison" or not self.room(side, to) or unit not in self.board[side][loc]:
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
    def trigger(self, side, loc, unit):
        """Run a card's On Reveal, as many times as it repeats here."""
        place = self.place(loc)
        if place in ("Knowhere", "Deep Space"):
            return
        for _ in range(1 + (place == "Kamar-Taj") + self.ongoing("Wong", side, loc)):
            if any(self.ongoing("Cosmo", s, loc) for s in (ME, OPP)):
                return
            if unit.text in effects.ON_REVEAL:
                effects.ON_REVEAL[unit.text](self, side, loc, unit)

    def reveal(self, side, loc, unit, played_here):
        place = self.place(loc)
        unit.revealed = True
        if place == "Proscenium" or (place == "Josie's" and played_here >= 2):
            unit.power += 2
        self.filled(side, loc)
        self.trigger(side, loc, unit)
        self.last[side] = unit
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
            self.draw(side, unit)
        elif place == "Cloning Vats":
            self.draw(side, unit)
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
            if place not in locations.ACTIVE:
                continue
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
            elif place == "Ta Lo":
                for side in (ME, OPP):
                    if self.hands[side]:
                        i = self.pick(side, range(len(self.hands[side])))
                        name, value, power = self.hands[side][i]
                        self.hands[side][i] = name, value, power + 1
        for side in (ME, OPP):
            for loc, unit in self.everyone(side):
                if unit.text not in ("Isca the Unbeaten", "Adam Warlock", "Attuma"):
                    continue
                totals = [sum(row) for row in self.powers(loc)]
                ahead = totals[side] - totals[1 - side]
                if unit.text == "Isca the Unbeaten" and ahead < 0:
                    unit.power *= 2
                elif unit.text == "Adam Warlock" and ahead <= 0:
                    unit.power += 1
                elif unit.text == "Attuma":
                    shown = dict(self.shown(side, loc))     # another Attuma may have destroyed this one
                    weaker = [u for u, p in shown.items() if unit in shown and p < shown[unit]]
                    if weaker:
                        self.destroy(side, loc, self.pick(side, weaker))
        for side in (ME, OPP):
            for _ in range(sum(c[0] == "Black Cat" for c in self.hands[side])):
                self.discard(side, [c[0] for c in self.hands[side]].index("Black Cat"))

    def end_of_game(self):
        for side in (ME, OPP):
            for loc, unit in self.everyone(side):
                hand = self.hands[side]
                if unit.text == "Dracula" and self.place(loc) != "Deep Space" and hand:
                    i = self.pick(side, range(len(hand)))
                    power = hand[i][2]
                    unit.power += power * self.discard(side, i)

    # --- scoring ---
    def known_cost(self, unit):
        if unit.cost is None:
            raise ValueError(f"These locations need the cost of {unit.name}")
        return unit.cost

    def powers(self, loc):
        """Shown Power of each revealed card here: [mine, theirs]."""
        place, rows = self.place(loc), []
        helped = {side for side in (ME, OPP) for l in range(3) for u in self.board[side][l] if u.text in TEAM_BOOSTS}
        for side in (ME, OPP):
            here, enemies = self.seen(side, loc), len(self.seen(1 - side, loc))
            held = len(self.hands[side])
            blue = kazar = patriot = captain = 0
            if side in helped:
                blue = self.ongoing_anywhere("Blue Marvel", side)
                kazar = self.ongoing_anywhere("Ka-Zar", side)
                patriot = self.ongoing_anywhere("Patriot", side)
                captain = self.ongoing("Captain America", side, loc)
            bonus = FLAT_POWER.get(place, 0) + 2 * self.ongoing("Red Skull", 1 - side, loc)
            if place == "Atlantis" and len(here) == 1:
                bonus += 5
            elif place == "Smithsonian Museum":
                bonus += sum(map(self.is_ongoing, here))
            row = []
            for unit in here:
                power = unit.power + bonus + kazar * (unit.cost == 1)
                power += blue - (self.ongoing_times(side, loc, unit) if unit.text == "Blue Marvel" else 0)
                if patriot and (unit.name in NO_ABILITY or not unit.text):
                    power += 2 * patriot
                if captain and self.is_ongoing(unit) and unit.text != "Captain America":
                    power += 2 * captain
                own = unit.text in SELF_BOOSTS and {
                    "Morbius": 2 * self.discards[side], "Knull": self.destroyed_power,
                    "Devil Dinosaur": 2 * held, "Punisher": enemies, "Strong Guy": 6 * (held <= 1),
                    "Namor": 6 * (len(here) == 1), "Ant Man": 4 * (len(here) == SLOTS),
                    "Lizard": -4 * (enemies == SLOTS)}[unit.text]
                if own:
                    power += own * self.ongoing_times(side, loc, unit)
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
        texts = {u.text for side in self.board for loc in side for u in loc}
        for side in (ME, OPP) if texts & {"Mister Fantastic", "Klaw", "Iron Man"} else ():
            fantastic = [self.ongoing("Mister Fantastic", side, l) for l in range(3)]
            klaw = [self.ongoing("Klaw", side, l) for l in range(3)]
            for loc in range(3):
                near = sum(fantastic[l] for l in range(3) if abs(l - loc) == 1)
                base[loc][side] += 3 * near + (6 * klaw[loc - 1] if loc else 0)
                base[loc][side] *= 2 ** self.ongoing("Iron Man", side, loc)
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
        for side in (ME, OPP):
            if "The Living Tribunal" in texts and self.ongoing_anywhere("The Living Tribunal", side):
                share = sum(f[side] for f in final) / 3
                for f in final:
                    f[side] = share
        return [(0, 0) if loc in self.gone else tuple(f) for loc, f in enumerate(final)]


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
    game = Game(turn, chance, reply)
    ahead = leader(game.totals(), turn.locations)      # whoever is winning reveals first
    queue = {ME: [], OPP: []}
    for name, loc in plays:                            # cards leave the hand before any reveal
        card = held(turn, name)
        game.hands[ME].remove(card)
        unit = Unit(name, card[2], cost(turn, name), revealed=False)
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
            game.discards[OPP] += reply.discards
    game.end_of_turn()
    if last:
        game.end_of_game()
    return game


from . import effects  # noqa: E402  (effects.py needs the names above)
