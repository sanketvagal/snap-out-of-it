"""Rules engine for one final turn (turn 6 or later).

I play cards from the deck in cards.py. The opponent's turn is a Reply: cards that show
up and discards that happen. effects.py has their On Reveal texts, and the Ongoing ones are
here. The rules I had to guess are in README.md.
"""
from dataclasses import dataclass, field
from itertools import combinations
from typing import Dict, FrozenSet, List, Optional, Tuple

from . import locations
from .cards import CARDS, HAS_REVEAL, NO_ABILITY, ONGOING
from .luck import Luck

LEFT, MIDDLE, RIGHT = 0, 1, 2
ME, OPP = 0, 1
SLOTS, HAND_LIMIT = 4, 7
TEAM_BOOSTS = {"Blue Marvel", "Ka-Zar", "Patriot", "Captain America", "Cerebro", "Ozymandias"}
SELF_BOOSTS = {"Morbius", "Knull", "Devil Dinosaur", "Punisher", "Strong Guy", "Namor", "Ant Man", "Lizard",
               "Gorr the God Butcher", "Dazzler", "Ronan the Accuser", "Darkhawk", "Hydra Stomper", "Goliath",
               "Orka", "Mojo", "Ajax"}
# These change the Power of the cards at their own location.
LOCAL = {"Typhoid Mary", "Man-Thing", "U.S. Agent", "Jack Flag", "Diamondback"}
NEXT_CARD = {"Forge", "Stick", "Shuri", "Zero"}    # they change the next card their owner plays
UNKNOWN = ("Unknown card", 3, 3)           # stands in for a card nobody can predict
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
    created: bool = False                  # not from anyone's deck
    side: int = ME
    fresh: bool = False                    # played this turn
    moved: bool = False                    # moved this turn
    spent: bool = False                    # has used something it can only do once

    def __post_init__(self):
        if self.text is None:
            self.text = self.name
        if self.base is None:
            self.base = CARDS[self.name][1] if self.name in CARDS else self.power
        if self.cost is None and self.name in CARDS:
            self.cost = CARDS[self.name][0]
        self.created = self.created or self.name not in CARDS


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
    opp_played: int = 1                    # how many cards they played last turn (Sasquatch)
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
    unspent: int = 0                       # Energy they had left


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


class Dice(Chance):
    """Picks at random instead of replaying a path."""

    def __init__(self, luck):
        super().__init__()
        self.luck = luck

    def pick(self, options):
        options = list(options)
        return options[0] if len(options) == 1 else self.luck.choice(options)


def outcomes(run, limit=float("inf")):
    """[(probability, result)] for every way the random choices can go.

    Past `limit` ways, it's a random sample of that many.
    """
    found, stack = [], [[]]
    while stack:
        if len(found) + len(stack) > limit:
            luck = Luck(1)
            return [(1 / limit, run(Dice(luck))) for _ in range(limit)]
        path = stack.pop()
        chance = Chance(path)
        result = run(chance)
        prob = 1.0
        for width in chance.widths:
            prob /= width
        found.append((prob, result))
        taken = path + [0] * (len(chance.widths) - len(path))
        for i in range(len(path), len(taken)):
            stack.extend(taken[:i] + [k] for k in range(1, chance.widths[i]))
    return found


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
    name, printed, power = card
    value, mine = printed, [u for loc in turn.board[side] for u in loc]
    theirs = [u for loc in turn.board[1 - side] for u in loc]
    if name == "Death":
        value -= destroyed
    elif name == "Sasquatch":
        value -= len(turn.last_turn) if side == ME else turn.opp_played
    elif name == "Mockingbird":
        value -= sum(u.created for u in mine)
    elif name == "Stature" and (turn.opp_discards if side == ME else turn.discards):
        value = 1
    elif name == "Wilson Fisk" and mine and max(u.power for u in mine) > max((u.power for u in theirs), default=-99):
        value = 3
    if any(u.text == "Sera" for u in mine):
        value = max(value - 1, min(value, 1))
    if power <= 1 and any(u.text == "Ravonna Renslayer" for u in mine):
        value = max(value - 1, min(value, 1))
    value = place_cost(turn, value)
    if any(u.text == "Mobius M. Mobius" for u in theirs):
        value = max(value, printed)
    return value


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
    if name == "Ebony Maw":                # never after turn 3
        return []
    space = [l for l in range(3) if len(turn.board[side][l]) < capacity(turn, l)]
    if any(u.text == "War Machine" for loc in turn.board[side] for u in loc):
        return space
    found = [l for l in space if allows(turn, l, price(turn, side, card, turn.destroyed), power)
             and not (name == "Giganto" and l != LEFT)
             and not (side == ME and turn.locations[l] == "Brooklyn Bridge" and l in turn.last_turn)
             and not (name == "Sentry" and l == RIGHT)
             and not (name == "Cull Obsidian" and not any(u.cost == 1 for u in turn.board[side][l]))
             and not (name == "Ikari" and not any(u.power < u.base for u in turn.board[1 - side][l]))
             and not any(u.text == "Ebony Maw" for u in turn.board[side][l])
             and not (price(turn, side, card, turn.destroyed) >= 4
                      and any(u.text == "Goose" for either in turn.board for u in either[l]))
             and not any(u.text == "Professor X" for either in turn.board for u in either[l])]
    if name == "Crossbones" and found:
        now = Game(turn, Chance()).totals()
        found = [l for l in found if now[l][side] > now[l][1 - side]]
    return found


def most_cards(turn, side):
    """How many cards this player can play in one turn."""
    return 1 if any(u.text == "Electro" for loc in turn.board[side] for u in loc) else 99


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
        self.board = [[[Unit(u.name, u.power, u.cost, True, u.text, u.base, u.created, side) for u in loc]
                       for loc in turn.board[side]] for side in (ME, OPP)]
        self.hands = [[held(turn, c) for c in turn.hand], list(reply.hand)]      # (name, cost, power)
        self.piles = [[held(turn, c) for c in turn.discarded], list(turn.opp_discarded)]
        self.discards = [turn.discards, turn.opp_discards]
        self.last = [next((u for loc in self.board[side] for u in loc if u.name == name), None)
                     for side, name in ((ME, turn.last), (OPP, turn.opp_last))]
        self.gone = set()
        self.unspent = [turn.energy, reply.unspent]
        self.moves = [0, 0]                # for Hydra Stomper
        self.next_bonus = [0, 0]           # Forge and Stick
        self.next_double = [None, None]    # Shuri: the location where it counts
        self.next_blank = [False, False]   # Zero
        self.repeating = []                # cards whose On Reveal is running
        self.played = [0, 0]               # cards played this turn
        self.destroyed, self.destroyed_power = turn.destroyed, turn.destroyed_power
        self.used = set(turn.used)
        for side in (ME, OPP):
            for loc in range(3):
                if len(self.board[side][loc]) >= SLOTS:
                    self.used.add((side, loc))   # a full Clubhouse was already used
        self.waiting = list(self.last)     # the cards played just before this turn
        for side in (ME, OPP):
            for loc, unit in self.everyone(side):
                if unit is self.last[side] and unit.text in NEXT_CARD:
                    self.trigger(side, loc, unit)

    # --- basics ---
    def place(self, loc):
        return self.turn.locations[loc]

    def space(self, side, loc):
        """Is there an empty slot? Enough to play or move a card here."""
        return loc not in self.gone and len(self.board[side][loc]) < capacity(self.turn, loc)

    def room(self, side, loc):
        """Can a card be added here in some other way?"""
        return (self.space(side, loc) and not self.locked(loc)
                and not any(self.ongoing_anywhere("Stardust", s) for s in (ME, OPP)))

    def locked(self, loc):
        return any(self.ongoing("Professor X", s, loc) for s in (ME, OPP))

    def boost(self, unit, amount):
        """Give a card Power, or take it away."""
        if amount > 0:
            if unit.text == "Superior Iron Man":
                amount *= 2
            amount += 2 * (unit.text == "Sebastian Shaw")
            amount += sum(u.text == "Venus" and u is not unit for _, u in self.everyone(unit.side))
        elif amount < 0 and unit.text == "Colossus":
            return
        elif amount < 0:
            amount *= 2 ** self.ongoing_anywhere("Scorpion Brand New Day", 1 - unit.side)
        unit.power += amount

    def lead(self, side, loc):
        totals = [sum(row) for row in self.powers(loc)]
        return totals[side] - totals[1 - side]

    def has_strongest(self, side):
        """Does this player have the card with the highest Power?"""
        top = [max((p for loc in range(3) for p in self.powers(loc)[s]), default=-99) for s in (ME, OPP)]
        return top[side] > top[1 - side]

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
        card = self.hands[side].pop(index)
        self.discards[side] += 1
        if card[0] in triggers.ON_DISCARD:
            triggers.ON_DISCARD[card[0]](self, side, card)
        else:
            self.piles[side].append(card)
        return True

    def take(self, side, card):
        """Add a card to hand: (name, cost, power)."""
        if len(self.hands[side]) < HAND_LIMIT:
            self.hands[side].append(card)

    def destroy(self, side, loc, unit):
        safe = (self.place(loc) == "Wakanda" or self.locked(loc)
                or any(self.ongoing("Armor", s, loc) for s in (ME, OPP)) or unit.text == "Colossus"
                or (unit.cost in (1, 6) and self.ongoing_anywhere("Caiera", side)))
        if not safe and unit in self.board[side][loc]:
            self.board[side][loc].remove(unit)
            self.destroyed += 1
            self.destroyed_power += unit.power
            if self.works(unit, triggers.ON_DESTROY, loc):
                triggers.ON_DESTROY[unit.text](self, side, loc, unit)

    def add(self, side, loc, name, power, cost=1, text=None, created=True):
        """Put a card here without revealing it from hand, so its On Reveal doesn't happen."""
        if self.room(side, loc):
            self.board[side][loc].append(Unit(name, power, cost, True, text, None, created, side))
            self.filled(side, loc)

    def boost_hand(self, side, amount):
        self.hands[side][:] = [(name, cost, power + amount) for name, cost, power in self.hands[side]]

    def draw(self, side, unit):
        """Put a copy of a card into hand, at its printed cost and Power."""
        self.take(side, (unit.name, *CARDS.get(unit.name, (unit.cost or 0, unit.base))))

    def move(self, side, loc, unit, to):
        if (self.place(loc) == "Island Prison" or not self.space(side, to) or unit not in self.board[side][loc]
                or unit.text == "Colossus" or self.ongoing("Mercury", 1 - side, loc)):
            return
        self.board[side][loc].remove(unit)
        self.board[side][to].append(unit)
        unit.moved = True
        self.moves[side] += 1
        self.boost(unit, {"Fisk Tower": -4, "K'un-Lun": 2}.get(self.place(to), 0))
        if unit.revealed and self.works(unit, triggers.ON_MOVE, to):
            triggers.ON_MOVE[unit.text](self, side, loc, unit, to)
        for either in (ME, OPP):
            for watcher in self.seen(either, to):
                if watcher.text == "Kraven" and watcher is not unit:
                    self.boost(watcher, 2)
                elif watcher.text == "Kingpin" and either != side:
                    self.boost(unit, -2)
        self.filled(side, to)

    def pull_back(self, side, loc, unit):
        """Return a card to its owner's hand. False if the hand is full."""
        if len(self.hands[side]) >= HAND_LIMIT or unit not in self.board[side][loc]:
            return False
        self.board[side][loc].remove(unit)
        self.hands[side].append((unit.name, unit.cost or 0, unit.power))
        return True

    def elsewhere(self, side, loc):
        return [l for l in range(3) if l != loc and self.room(side, l)]

    def exits(self, side, loc):
        """Locations a card here could move to."""
        return [l for l in range(3) if l != loc and self.space(side, l)]

    def copy(self, unit):
        return Unit(unit.name, unit.power, unit.cost, True, unit.text, unit.base, True, unit.side)

    def switch_sides(self, loc, unit):
        side = unit.side
        if self.room(1 - side, loc):
            self.board[side][loc].remove(unit)
            self.board[1 - side][loc].append(unit)
            unit.side = 1 - side

    def works(self, unit, table, loc):
        return unit.text in table and self.place(loc) != "Deep Space"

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
                    self.boost(unit, 1)
        elif self.place(loc) == "Our Lady of Saints":
            self.board[side][loc] = [Unit("Symbiote", sum(u.power for u in self.board[side][loc]), side=side)]

    # --- revealing ---
    def trigger(self, side, loc, unit):
        """Run a card's On Reveal, as many times as it repeats here."""
        place = self.place(loc)
        if place in ("Knowhere", "Deep Space") or unit in self.repeating:
            return                         # Odin and Misery would repeat each other forever
        self.repeating.append(unit)
        for _ in range(1 + (place == "Kamar-Taj") + self.ongoing("Wong", side, loc)
                       + (self.ongoing("Joaquin Torres Falcon II", side, loc) if unit.cost == 1 else 0)):
            if any(self.ongoing("Cosmo", s, loc) for s in (ME, OPP)):
                break
            if unit.text in effects.ON_REVEAL:
                effects.ON_REVEAL[unit.text](self, side, loc, unit)
        self.repeating.remove(unit)

    def reveal(self, side, loc, unit, played_here):
        place = self.place(loc)
        unit.revealed = True
        if place == "Proscenium" or (place == "Josie's" and played_here >= 2):
            self.boost(unit, 2)
        bonus, self.next_bonus[side] = self.next_bonus[side], 0
        self.boost(unit, bonus)
        if self.next_blank[side]:
            unit.text = ""
        if self.next_double[side] == loc:
            self.boost(unit, unit.power)
        self.next_blank[side], self.next_double[side] = False, None
        for at, ally in self.everyone(side):
            if ally.text == "Jeff the Baby Dolphin!?" and at == loc and ally is not unit:
                self.boost(unit, 1)
            elif ally.text == "Galacta" and at != loc and not ally.spent:
                ally.spent = True
                self.boost(unit, 2)
        if unit.text == "Scorpion Brand New Day":       # reductions they already have are doubled too
            for _, enemy in self.everyone(1 - side):
                enemy.power -= max(0, enemy.base - enemy.power) * self.ongoing_times(side, loc, unit)
        self.filled(side, loc)
        self.trigger(side, loc, unit)
        self.last[side] = unit
        watchers = [(s, at, u) for s in (ME, OPP) for at, u in self.everyone(s) if u is not unit]
        for either, at, watcher in watchers:
            if self.works(watcher, triggers.AFTER_PLAY, at) and watcher in self.board[either][at]:
                triggers.AFTER_PLAY[watcher.text](self, either, at, watcher, loc, unit)
        if unit in self.board[side][loc]:
            self.after_play(side, loc, unit)

    def after_play(self, side, loc, unit):
        place = self.place(loc)
        if place in ("Altar of Death", "Death's Domain") or (place == "Vormir" and self.once(side, loc)):
            self.destroy(side, loc, unit)
        elif place == "Danger Room" and self.chance.pick(range(4)) == 0:
            self.destroy(side, loc, unit)
        elif place == "Shuri's Lab":
            self.boost(unit, unit.power)
        elif place == "Quantum Realm":
            unit.power = 2
        elif place == "Luke's Bar":
            self.board[side][loc].remove(unit)
            self.draw(side, unit)
        elif place == "Cloning Vats":
            self.draw(side, unit)
        elif place == "Bar Sinister":
            while self.room(side, loc):
                self.board[side][loc].append(self.copy(unit))
        elif place == "Crimson Citadel" and self.once(side, loc):
            enemies = self.everyone(1 - side)
            if enemies:
                self.boost(self.chance.pick(enemies)[1], -2)
                self.boost(unit, 2)
        elif place == "Castle Zemo" and self.once(side, loc):
            self.switch_sides(loc, unit)
        elif place == "Sinister London":
            spots = self.elsewhere(side, loc)
            if spots:
                to = self.chance.pick(spots)
                self.board[side][to].append(self.copy(unit))
                self.filled(side, to)
        elif place == "Spider Island" or (place == "Aunt May's" and self.once(side, loc)):
            self.boost(unit, 3 if place == "Aunt May's" else 0)
            spots = self.exits(side, loc)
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
                    self.boost(unit, 1 if place == "Muir Island" else -1)
            elif place == "Boardwalk":
                for unit in here:
                    self.boost(unit, int(shown[unit] == min(shown.values())))
            elif place == "Madripoor" and here:
                top = max(map(self.known_cost, here))
                for unit in here:
                    self.boost(unit, 2 * (self.known_cost(unit) == top))
            elif place == "Warrior Falls" and len(here) > 1:
                for side in (ME, OPP):
                    for unit in list(self.board[side][loc]):
                        if shown[unit] == min(shown.values()):
                            self.destroy(side, loc, unit)
            elif place == "Yggdrasil":
                other = self.chance.pick([l for l in range(3) if l != loc])
                for unit in self.board[ME][other] + self.board[OPP][other]:
                    self.boost(unit, 1)
            elif place == "Great Web":
                side = self.chance.pick((ME, OPP))
                movable = [(l, u) for l, u in self.everyone(side) if l != loc and self.place(l) != "Island Prison"]
                if movable and self.space(side, loc):
                    start, unit = self.chance.pick(movable)
                    self.move(side, start, unit, loc)
            elif place == "Ta Lo":
                for side in (ME, OPP):
                    if self.hands[side]:
                        i = self.pick(side, range(len(self.hands[side])))
                        name, value, power = self.hands[side][i]
                        self.hands[side][i] = name, value, power + 1
        self.run(triggers.END_OF_TURN)
        for side in (ME, OPP):
            for _ in range(sum(c[0] == "Black Cat" for c in self.hands[side])):
                self.discard(side, [c[0] for c in self.hands[side]].index("Black Cat"))

        for side in (ME, OPP):
            for card in [c for c in self.hands[side] if c[0] == "Makkari"]:
                open_spots = [l for l in range(3) if self.room(side, l)]
                if open_spots:
                    self.hands[side].remove(card)
                    self.add(side, self.pick(side, open_spots), card[0], card[2], card[1], created=False)

    def end_of_game(self):
        self.run(triggers.END_OF_GAME)

    def run(self, table):
        for side in (ME, OPP):
            for loc, unit in self.everyone(side):
                if self.works(unit, table, loc) and unit in self.board[side][loc]:
                    table[unit.text](self, side, loc, unit)

    # --- scoring ---
    def known_cost(self, unit):
        if unit.cost is None:
            raise ValueError(f"These locations need the cost of {unit.name}")
        return unit.cost

    def powers(self, loc, cerebro=True):
        """Shown Power of each revealed card here: [mine, theirs]."""
        place, rows = self.place(loc), []
        helped = {side for side in (ME, OPP) for l in range(3) for u in self.board[side][l] if u.text in TEAM_BOOSTS}
        local = [(s, u, self.ongoing_times(s, loc, u)) for s in (ME, OPP) for u in self.seen(s, loc) if u.text in LOCAL]
        for side in (ME, OPP):
            here, enemies = self.seen(side, loc), len(self.seen(1 - side, loc))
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
                own = self.self_boost(side, unit, len(here), enemies) if unit.text in SELF_BOOSTS else 0
                if own:
                    power += own * self.ongoing_times(side, loc, unit)
                if unit.name == "Rock" and side in helped:
                    power += 3 * self.ongoing_anywhere("Ozymandias", side)
                if place == "Lake Hellas" and self.known_cost(unit) == 1:
                    power += 2
                elif place == "Washington D.C." and unit.name in NO_ABILITY:
                    power += 3
                if local:
                    power += self.local_boost(local, side, unit)
                if unit.text == "Superior Iron Man":
                    power += max(0, power - unit.power) * self.ongoing_times(side, loc, unit)
                row.append(power)
            brains = self.ongoing_anywhere("Cerebro", side) if cerebro and side in helped else 0
            if brains:
                plain = [(u, p) for l in range(3) for u, p in zip(self.seen(side, l), self.powers(l, False)[side])
                         if u.text != "Cerebro"]
                top = {u for u, p in plain if p == max(p for _, p in plain)}
                row = [p + 3 * brains * (u in top) for u, p in zip(here, row)]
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

    def local_boost(self, sources, side, unit):
        total = 0
        for owner, source, times in sources:
            text = source.text
            if text == "Typhoid Mary" and owner == side and unit is not source:
                total -= 2 * times
            elif text == "Man-Thing" and unit.cost is not None and unit.cost <= 3:
                total -= 2 * times
            elif text == "U.S. Agent" and unit.cost is not None and unit.cost >= 4:
                total -= 3 * times
            elif text == "Jack Flag" and owner == side and unit is not source and unit.power > unit.base:
                total += 2 * times
            elif text == "Diamondback" and owner != side and unit.power < unit.base:
                total -= 2 * times
        return total

    def self_boost(self, side, unit, here, enemies):
        """What a card's own Ongoing adds to it."""
        held = len(self.hands[side])
        text = unit.text
        if text == "Morbius":
            return 2 * self.discards[side]
        if text == "Knull":
            return self.destroyed_power
        if text == "Devil Dinosaur":
            return 2 * held
        if text == "Punisher":
            return enemies
        if text == "Strong Guy":
            return 6 * (held <= 1)
        if text == "Namor":
            return 6 * (here == 1)
        if text == "Ant Man":
            return 4 * (here == SLOTS)
        if text == "Lizard":
            return -4 * (enemies == SLOTS)
        if text == "Gorr the God Butcher":
            return 2 * sum(u.text in HAS_REVEAL for s in (ME, OPP) for _, u in self.everyone(s))
        if text == "Dazzler":
            return 2 * sum(len(loc) == SLOTS for loc in self.board[side])
        if text == "Ronan the Accuser":
            return 2 * len(self.hands[1 - side])
        if text == "Darkhawk":
            return 2 * max(0, 9 - self.turn.number)        # 12 cards, 3 drawn first, then 1 a turn
        if text == "Goliath":
            return sum(self.is_ongoing(u) for _, u in self.everyone(side) if u is not unit)
        if text == "Orka":
            return 7 * (here == 1)
        if text == "Mojo":
            return 6 * (here == SLOTS and enemies == SLOTS)
        if text == "Ajax":
            return sum(u.power < u.base for s in (ME, OPP) for _, u in self.everyone(s))
        return self.moves[side]                            # Hydra Stomper

    def totals(self):
        rows = [self.powers(loc) for loc in range(3)]
        base = [[sum(side) for side in row] for row in rows]
        plain = [list(b) for b in base]
        for loc, place in enumerate(self.turn.locations):
            mine, theirs = len(rows[loc][ME]), len(rows[loc][OPP])
            if place == "Mojoworld" and mine != theirs:
                base[loc][ME if mine > theirs else OPP] += 100
        texts = {u.text for side in self.board for loc in side for u in loc}
        for side in (ME, OPP) if texts & {"Mister Fantastic", "Klaw", "Iron Man", "Starbrand", "Omega Red"} else ():
            fantastic = [self.ongoing("Mister Fantastic", side, l) for l in range(3)]
            klaw = [self.ongoing("Klaw", side, l) for l in range(3)]
            for loc in range(3):
                near = sum(fantastic[l] for l in range(3) if abs(l - loc) == 1)
                base[loc][side] += 3 * near + (6 * klaw[loc - 1] if loc else 0)
                base[loc][side] *= 2 ** self.ongoing("Iron Man", side, loc)
            brand = [self.ongoing("Starbrand", 1 - side, l) for l in range(3)]
            for loc in range(3):
                base[loc][side] += 3 * (sum(brand) - brand[loc])
                for other in range(3):
                    if other != loc and plain[other][side] > plain[other][1 - side]:
                        base[loc][side] += 3 * self.ongoing("Omega Red", side, other)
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
        unit = Unit(name, card[2], cost(turn, name), revealed=False, fresh=True)
        game.unspent[ME] -= unit.cost
        game.board[ME][loc].append(unit)
        queue[ME].append((loc, unit))
    for name, power, loc, *price in reply.cards:
        if game.space(OPP, loc):
            unit = Unit(name, power, price[0] if price else None, revealed=False, side=OPP, fresh=True)
            game.board[OPP][loc].append(unit)
            queue[OPP].append((loc, unit))

    game.played = [len(queue[ME]), len(queue[OPP])]
    first = {1: ME, -1: OPP}.get(ahead)
    if first is None:
        first = chance.pick((ME, OPP)) if queue[ME] and queue[OPP] else ME
    for side in (first, 1 - first):
        for loc, unit in queue[side]:
            now = next((l for l in range(3) if unit in game.board[side][l]), None)   # Juggernaut may move it
            if now is not None:
                game.reveal(side, now, unit, sum(l == loc for l, _ in queue[side]))
        if side == OPP:
            game.discards[OPP] += reply.discards
    game.end_of_turn()
    if last:
        game.end_of_game()
    return game


from . import effects, triggers  # noqa: E402  (they need the names above)
