"""What cards do when they reveal, for either player.

Each function gets the game, who played the card, the location and the card. game.pick makes the
random choices: mine are all played out, theirs come from the seed. Texts are from the Kaggle card file,
December 2026. Cards that aren't here count at printed Power.
"""
from .cards import HAS_REVEAL, KIND, NO_ABILITY
from .engine import LEFT, ME, MIDDLE, OPP, RIGHT, UNKNOWN
from .triggers import TABLES

ON_REVEAL = {}


def card(name):
    def save(effect):
        ON_REVEAL[name] = effect
        return effect
    return save


def allies(game, side, loc, unit):
    return [u for u in game.seen(side, loc) if u is not unit]


def others(loc):
    return [l for l in range(3) if l != loc]


def lowest(game, picker, side, loc, skip=None):
    """The weakest revealed card here by shown Power."""
    here = [(p, u) for u, p in game.shown(side, loc) if u is not skip]
    low = min((p for p, _ in here), default=None)
    return game.pick(picker, [u for p, u in here if p == low]) if here else None


# --- Power ---
@card("Black Panther")
def _(game, side, loc, unit):
    game.boost(unit, unit.power)


@card("Spectrum")
def _(game, side, loc, unit):
    for _, ally in game.everyone(side):
        game.boost(ally, 2 * game.is_ongoing(ally))


@card("Silver Surfer")
def _(game, side, loc, unit):
    for _, ally in game.everyone(side):
        game.boost(ally, 2 * (ally is not unit and ally.cost == 3))


@card("Ironheart")
def _(game, side, loc, unit):
    for ally in game.pick_some(side, [u for _, u in game.everyone(side) if u is not unit], 2):
        game.boost(ally, 3)


@card("Hazmat")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for _, other in game.everyone(either):
            game.boost(other, -(other is not unit))


@card("Wolfsbane")
def _(game, side, loc, unit):
    game.boost(unit, 2 * len(allies(game, side, loc, unit)))


@card("Gilgamesh")
def _(game, side, loc, unit):
    game.boost(unit, sum(u.power > u.base for _, u in game.everyone(side) if u is not unit))


@card("Taskmaster")
def _(game, side, loc, unit):
    if game.last[side]:
        unit.power = game.last[side].power


@card("Shadow King")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for other in game.seen(either, loc):
            other.power = other.base


# --- adding cards ---
def add_elsewhere(name, power, copies=1):
    def effect(game, side, loc, unit):
        for to in others(loc):
            for _ in range(copies):
                game.add(side, to, name, power)
    return effect


ON_REVEAL["Doctor Doom"] = add_elsewhere("DoomBot", 5)
ON_REVEAL["Ultron"] = add_elsewhere("Drone", 2, 4)


@card("White Tiger")
def _(game, side, loc, unit):
    spots = game.elsewhere(side, loc)
    if spots:
        game.add(side, game.pick(side, spots), "Tiger", 10)


@card("Brood")
def _(game, side, loc, unit):
    for _ in range(2):
        game.add(side, loc, "Broodling", unit.power)


@card("Mister Sinister")
def _(game, side, loc, unit):
    game.add(side, loc, "Sinister Clone", unit.power)


@card("Arnim Zola")
def _(game, side, loc, unit):
    team = allies(game, side, loc, unit)
    if team:
        ally = game.pick(side, team)
        game.destroy(side, loc, ally)
        if ally not in game.board[side][loc]:
            for to in others(loc):
                game.add(side, to, ally.name, ally.power, ally.cost, ally.text)


@card("Anti-Polar Magneto")
def _(game, side, loc, unit):
    hand = game.hands[side]
    for to in others(loc):
        options = [i for i, c in enumerate(hand) if c[1] in (3, 4)]
        if options and game.room(side, to):
            name, cost, power = hand.pop(game.pick(side, options))
            game.add(side, to, name, power, cost, created=False)


# --- discarding and bringing back ---
@card("M.O.D.O.K.")
def _(game, side, loc, unit):
    for _ in range(len(game.hands[side])):
        game.discard(side, 0)


@card("Blade")
def _(game, side, loc, unit):
    if game.hands[side]:
        game.discard(side, len(game.hands[side]) - 1)


def discard_top(value):
    """Discard the card that scores highest, picking at random between equals."""
    def effect(game, side, loc, unit):
        scores = [value(game, side, c) for c in game.hands[side]]
        if scores:
            game.discard(side, game.pick(side, [i for i, v in enumerate(scores) if v == max(scores)]))
    return effect


ON_REVEAL["Lady Sif"] = discard_top(lambda game, side, c: game.cost(side, c))
ON_REVEAL["Sword Master"] = discard_top(lambda game, side, c: c[2])
ON_REVEAL["Colleen Wing"] = discard_top(lambda game, side, c: -game.cost(side, c))


@card("Corvus Glaive")
def _(game, side, loc, unit):
    for i in sorted(game.pick_some(side, range(len(game.hands[side])), 2), reverse=True):
        game.discard(side, i)


@card("Gambit")
def _(game, side, loc, unit):
    enemies, hand = game.everyone(1 - side), game.hands[side]
    if hand and game.discard(side, game.pick(side, range(len(hand)))) and enemies:
        game.destroy(1 - side, *game.pick(side, enemies))


def bring_back(game, side, index, to, power=None):
    if game.room(side, to):
        name, cost, own = game.piles[side].pop(index)
        game.add(side, to, name, own if power is None else power, cost, created=False)


@card("Ghost Rider")
def _(game, side, loc, unit):
    if game.piles[side] and game.room(side, loc):
        bring_back(game, side, game.pick(side, range(len(game.piles[side]))), loc)


@card("Khonshu")
def _(game, side, loc, unit):
    spots = game.elsewhere(side, loc)
    if game.piles[side] and spots:
        index = game.pick(side, range(len(game.piles[side])))
        bring_back(game, side, index, game.pick(side, spots), 5)


@card("Hela")
def _(game, side, loc, unit):
    pile = game.piles[side]
    for cost in sorted({game.cost(side, c) for c in pile}):
        spots = [l for l in range(3) if game.room(side, l)]
        if spots:
            index = game.pick(side, [i for i, c in enumerate(pile) if game.cost(side, c) == cost])
            bring_back(game, side, index, game.pick(side, spots))


# --- destroying and moving ---
@card("Shang-Chi")
def _(game, side, loc, unit):
    big = [u for u, power in game.shown(1 - side, loc) if power >= 10]
    if big:
        game.destroy(1 - side, loc, game.pick(side, big))


@card("Killmonger")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for place, other in game.everyone(either):
            if other.cost == 1:
                game.destroy(either, place, other)


@card("Deathlok")
def eat(game, side, loc, unit):
    """Returns the Power of each ally destroyed here."""
    eaten = []
    for ally in allies(game, side, loc, unit):
        game.destroy(side, loc, ally)
        if ally not in game.board[side][loc]:
            eaten.append(ally.power)
    return eaten


@card("Carnage")
def _(game, side, loc, unit):
    game.boost(unit, 2 * len(eat(game, side, loc, unit)))


@card("Venom")
def _(game, side, loc, unit):
    game.boost(unit, sum(eat(game, side, loc, unit)))


@card("Destroyer")
def _(game, side, loc, unit):
    for place, ally in game.everyone(side):
        if place != loc:
            game.destroy(side, place, ally)


@card("Galactus")
def _(game, side, loc, unit):
    totals = [sum(row) for row in game.powers(loc)]
    if totals[side] > totals[1 - side] and len(game.board[side][loc]) == 1:
        for place in others(loc):
            game.gone.add(place)
            game.board[ME][place], game.board[OPP][place] = [], []


@card("Magneto")
def _(game, side, loc, unit):
    for place, enemy in game.everyone(1 - side):
        if place != loc and enemy.cost in (3, 4):
            game.move(1 - side, place, enemy, loc)


@card("Aero")
def _(game, side, loc, unit):
    for place, enemy in game.everyone(1 - side):
        if enemy is game.last[1 - side] and place != loc:
            game.move(1 - side, place, enemy, loc)


@card("Stegron")
def _(game, side, loc, unit):
    enemies = game.seen(1 - side, loc)
    if enemies and loc < 2:
        game.move(1 - side, loc, game.pick(side, enemies), loc + 1)


@card("Heimdall")
def _(game, side, loc, unit):
    for place in (1, 2):
        for ally in game.seen(side, place):
            if ally is not unit:
                game.move(side, place, ally, place - 1)


@card("Hobgoblin")
def _(game, side, loc, unit):
    if unit in game.board[side][loc]:
        game.switch_sides(loc, unit)


@card("Viper")
def _(game, side, loc, unit):
    ally = lowest(game, side, side, loc, unit)
    if ally:
        game.switch_sides(loc, ally)


# --- card text ---
@card("Enchantress")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for other in game.seen(either, loc):
            if game.is_ongoing(other):
                other.text = ""


@card("Rogue")
def _(game, side, loc, unit):
    enemies = [u for u in game.seen(1 - side, loc) if game.is_ongoing(u)]
    if enemies:
        enemy = game.pick(side, enemies)
        unit.text, enemy.text = enemy.text, ""


@card("Red Guardian")
def _(game, side, loc, unit):
    enemy = lowest(game, side, 1 - side, loc)
    if enemy:
        game.boost(enemy, -2)
        enemy.text = ""


@card("Alioth")
def _(game, side, loc, unit):
    for enemy in game.board[1 - side][loc]:
        if not enemy.revealed:
            enemy.text = ""


@card("Mystique")
def _(game, side, loc, unit):
    if game.last[side] and game.is_ongoing(game.last[side]):
        unit.text = game.last[side].text


@card("Absorbing Man")
def _(game, side, loc, unit):
    if game.last[side] and game.last[side].text in ON_REVEAL and game.last[side].text != "Absorbing Man":
        unit.text = game.last[side].text
        ON_REVEAL[unit.text](game, side, loc, unit)


@card("Odin")
def _(game, side, loc, unit):
    for ally in allies(game, side, loc, unit):
        if ally.text != "Odin":
            game.trigger(side, loc, ally)


# --- more Power ---
@card("Aurora")
def _(game, side, loc, unit):
    for kind in ("reveal", "ongoing", "activate", "end"):
        for place in range(3):
            team = [u for u in game.seen(side, place) if u is not unit and kind in KIND.get(u.text, ())]
            if team:
                game.boost(game.pick(side, team), 2)


@card("Jane Foster Fractured Frontier")
def _(game, side, loc, unit):
    everyone = [u for either in (ME, OPP) for _, u in game.everyone(either) if u is not unit]
    for other in game.pick_some(side, everyone, 4):
        game.boost(other, 1 if other.side == side else -1)


@card("Forge")
def _(game, side, loc, unit):
    game.next_bonus[side] += 2


@card("Stick")
def _(game, side, loc, unit):
    game.next_bonus[side] += unit.power


@card("Scorpion")
def _(game, side, loc, unit):
    game.boost_hand(1 - side, -1)


# --- more cards ---
ON_REVEAL["Squirrel Girl"] = add_elsewhere("Squirrel", 1)


@card("Sam Wilson Captain America")
def _(game, side, loc, unit):
    spots = game.elsewhere(side, loc)
    if spots:
        game.add(side, game.pick(side, spots), "Cap's Shield", 0, 0)


@card("Leader")
def _(game, side, loc, unit):
    played = [(l, u) for l in range(3) for u in game.board[1 - side][l] if u.fresh]
    top = max((u.power for _, u in played), default=None)
    for place, enemy in played:
        if enemy.power == top:
            game.add(side, place, enemy.name, enemy.power, enemy.cost, enemy.text)


@card("Gladiator")
def _(game, side, loc, unit):
    if game.room(1 - side, loc):           # nobody can predict the card, but it's nearly always destroyed
        game.destroyed += 1
        game.destroyed_power += UNKNOWN[2]


def to_hand(*cards):
    def effect(game, side, loc, unit):
        for card in cards:
            game.take(side, card)
    return effect


ON_REVEAL["The Hood"] = to_hand(("Demon", 1, 6))
ON_REVEAL["Sentinel"] = to_hand(("Sentinel", 2, 3))
for name, count in {"Cable": 1, "Iron Patriot": 1, "Valentina": 1, "Agent 13": 1, "Maria Hill": 1, "Peni Parker": 1,
                    "Daken": 1, "The Ancient One": 1, "Agent Coulson": 2, "Hawkeye Kate Bishop": 2,
                    "Infinity Ultron": 2, "Prowler": 2, "Snowguard": 2, "Nick Fury": 3}.items():
    ON_REVEAL[name] = to_hand(*[UNKNOWN] * count)


@card("Crystal")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        game.take(either, UNKNOWN)


@card("Moon Girl")
def _(game, side, loc, unit):
    for held in list(game.hands[side]):
        game.take(side, held)


@card("Mother Askani")
def _(game, side, loc, unit):
    if game.hands[side]:
        name, cost, power = game.hands[side][0]
        game.take(side, (name, max(cost - 1, 0), power + 2))


@card("Mirage")
def _(game, side, loc, unit):
    name, cost, power = min(game.hands[1 - side], key=lambda c: c[1], default=UNKNOWN)
    game.take(side, (name, cost, power + 2))


# --- more moving and text ---
@card("Juggernaut")
def _(game, side, loc, unit):
    for enemy in list(game.board[1 - side][loc]):
        spots = game.exits(1 - side, loc)
        if enemy.fresh and spots:
            game.move(1 - side, loc, enemy, game.pick(side, spots))


@card("Grand Master")
def _(game, side, loc, unit):
    team = [u for u in allies(game, side, loc, unit) if u.text in HAS_REVEAL]
    if team and loc != MIDDLE and game.space(side, MIDDLE):
        ally = game.pick(side, team)
        game.move(side, loc, ally, MIDDLE)
        if ally in game.board[side][MIDDLE]:
            game.trigger(side, MIDDLE, ally)


@card("Techno-Organic Virus")
def _(game, side, loc, unit):
    for ally in allies(game, side, loc, unit):
        ally.text = "Techno-Organic Virus"
    game.take(side, ("Techno-Organic Virus", 2, 0))


# --- second batch ---
def simple(name):
    """For effects that are one line about the card itself."""
    return lambda effect: ON_REVEAL.__setitem__(name, effect)


simple("Hit-Monkey")(lambda game, side, loc, unit: game.boost(unit, 2 * (game.played[side] - 1)))
simple("Red Wolf Fractured Frontier")(lambda game, side, loc, unit: game.boost(unit, len(game.hands[side])))
simple("Red Hulk Fractured Frontier")(lambda game, side, loc, unit: game.boost(unit, -len(game.seen(1 - side, loc))))
simple("Medusa")(lambda game, side, loc, unit: game.boost(unit, 3 * (loc == MIDDLE)))
simple("Silver Sable")(lambda game, side, loc, unit: game.boost(unit, 2))
simple("Cassandra Nova")(lambda game, side, loc, unit: game.boost(unit, max(0, 9 - game.turn.number)))
simple("Nakia")(lambda game, side, loc, unit: game.boost_hand(side, 1))
simple("Rhino")(lambda game, side, loc, unit: game.add(side, loc, "Rock", 0))
simple("Sentry")(lambda game, side, loc, unit: game.add(side, RIGHT, "Void", -9, 4))
simple("Green Goblin")(ON_REVEAL["Hobgoblin"])


@card("Rocket Raccoon")
def _(game, side, loc, unit):
    game.boost(unit, 4 * any(u.fresh for u in game.board[1 - side][loc]))


ON_REVEAL["Gamora"] = ON_REVEAL["Rocket Raccoon"]


@card("Sage")
def _(game, side, loc, unit):
    game.boost(unit, 2 * len({p for either in (ME, OPP) for u, p in game.shown(either, loc) if u is not unit}))


@card("Shuri")
def _(game, side, loc, unit):
    game.next_double[side] = loc


@card("Zero")
def _(game, side, loc, unit):
    game.next_blank[side] = True


@card("Spider-Woman")
def _(game, side, loc, unit):
    for enemy in game.seen(1 - side, loc):
        game.boost(enemy, -1)


@card("Yellowjacket")
def _(game, side, loc, unit):
    for ally in allies(game, side, loc, unit):
        game.boost(ally, -1)


@card("Valkyrie")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for other in game.seen(either, loc):
            other.power = 3


@card("Karen Page")
def _(game, side, loc, unit):
    for cost in (1, 2, 3):
        team = [u for _, u in game.everyone(side) if u.cost == cost and u is not unit]
        if team:
            game.boost(game.pick(side, team), 2)


@card("Starhawk")
def _(game, side, loc, unit):
    for ally in game.seen(side, LEFT if game.turn.number % 2 else RIGHT):
        if ally is not unit:
            game.boost(ally, 1)


@card("Lady Bullseye")
def _(game, side, loc, unit):
    enemies = [u for _, u in game.everyone(1 - side)]
    for enemy in game.pick_some(side, enemies, 1 + max(0, game.unspent[side])):
        game.boost(enemy, -2)


@card("Hulkbuster")
def _(game, side, loc, unit):
    team = allies(game, side, loc, unit)
    if team and unit in game.board[side][loc]:
        game.board[side][loc].remove(unit)
        game.boost(game.pick(side, team), unit.power)


# hands
@card("Bast")
def _(game, side, loc, unit):
    game.hands[side][:] = [(name, cost, 3) for name, cost, _ in game.hands[side]]


@card("Gwenpool")
def _(game, side, loc, unit):
    hand = game.hands[side]
    for _ in range(3 if hand else 0):
        i = game.pick(side, range(len(hand)))
        name, cost, power = hand[i]
        hand[i] = name, cost, power + 2


@card("Black Bolt")
def _(game, side, loc, unit):
    costs = [game.cost(1 - side, c) for c in game.hands[1 - side]]
    if costs:
        game.discard(1 - side, game.pick(side, [i for i, c in enumerate(costs) if c == min(costs)]))


@card("Moon Knight")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        even = [i for i, c in enumerate(game.hands[either]) if game.cost(either, c) % 2 == 0]
        if even:
            game.discard(either, game.pick(side, even))


@card("White Queen")
def _(game, side, loc, unit):
    game.take(side, max(game.hands[1 - side], key=lambda c: c[1], default=UNKNOWN))


@card("Frigga")
def _(game, side, loc, unit):
    if game.last[side]:
        game.draw(side, game.last[side])


def to_their_hand(*cards):
    def effect(game, side, loc, unit):
        for held in cards:
            game.take(1 - side, held)
    return effect


ON_REVEAL["Master Mold"] = to_their_hand(("Sentinel", 2, 3), ("Sentinel", 2, 3))
ON_REVEAL["Maximus"] = to_their_hand(UNKNOWN, UNKNOWN)


@card("Toxin")
def _(game, side, loc, unit):
    for ally in allies(game, side, loc, unit):
        game.boost(unit, 2 * game.pull_back(side, loc, ally))


@card("Beast")
def _(game, side, loc, unit):
    for ally in allies(game, side, loc, unit):
        game.pull_back(side, loc, ally)


@card("Falcon")
def _(game, side, loc, unit):
    for place, ally in game.everyone(side):
        if ally.cost == 1 and ally is not unit:
            game.pull_back(side, place, ally)


# destroying
@card("Elektra")
def _(game, side, loc, unit):
    small = [u for u in game.seen(1 - side, loc) if u.cost == 1]
    if small:
        game.destroy(1 - side, loc, game.pick(side, small))


@card("Lady Deathstrike")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for other, power in game.shown(either, loc):
            if power <= 3:
                game.destroy(either, loc, other)


@card("Tombstone")
def _(game, side, loc, unit):
    for place in others(loc):
        ally = lowest(game, side, side, place)
        if ally:
            game.destroy(side, place, ally)


@card("Misery")
def _(game, side, loc, unit):
    team = [u for u in allies(game, side, loc, unit) if u.text != "Misery"]
    for ally in team:
        game.trigger(side, loc, ally)
    for ally in team:
        game.destroy(side, loc, ally)


@card("Annihilus")
def _(game, side, loc, unit):
    for place in range(3):
        for ally, power in game.shown(side, place):
            if power < 0:
                game.switch_sides(place, ally)
                if ally in game.board[side][place]:
                    game.destroy(side, place, ally)


@card("Cannonball")
def _(game, side, loc, unit):
    shown = game.shown(1 - side, loc)
    if shown:
        enemy = game.pick(side, [u for u, p in shown if p == max(p for _, p in shown)])
        exits = game.exits(1 - side, loc)
        if exits:
            game.move(1 - side, loc, enemy, game.pick(side, exits))
        else:
            game.destroy(1 - side, loc, enemy)
            if enemy not in game.board[1 - side][loc]:
                game.add(1 - side, loc, "Rock", 0)


# moving
@card("Doctor Strange")
def _(game, side, loc, unit):
    shown = [(l, u, p) for l in range(3) for u, p in game.shown(side, l) if u is not unit]
    for place, ally, power in shown:
        if place != loc and power == max(p for _, _, p in shown):
            game.move(side, place, ally, loc)


@card("Spider-Man")
def _(game, side, loc, unit):
    exits = game.exits(side, loc)
    if exits:
        to = game.pick(side, exits)
        game.move(side, loc, unit, to)
        enemies = game.seen(1 - side, loc)
        if enemies:
            game.move(1 - side, loc, game.pick(side, enemies), to)


@card("Ghost-Spider")
def _(game, side, loc, unit):
    for place, ally in game.everyone(side):
        if ally is game.last[side] and place != loc:
            game.move(side, place, ally, loc)


@card("Friendly Neighborhood Carnage")
def _(game, side, loc, unit):
    for ally in allies(game, side, loc, unit) if loc != RIGHT else ():
        game.move(side, loc, ally, loc + 1)
        game.boost(unit, 2 * (ally not in game.board[side][loc]))


@card("Polaris")
def _(game, side, loc, unit):
    small = [(l, u) for l, u in game.everyone(1 - side) if l != loc and u.cost in (1, 2)]
    if small:
        place, enemy = game.pick(side, small)
        game.move(1 - side, place, enemy, loc)


# Cards whose rules are in engine.py.
ELSEWHERE = {
    "Wong", "Cosmo", "Red Skull", "Morbius", "Knull", "Onslaught", "Iron Man", "Blue Marvel", "Ka-Zar",
    "Captain America", "Patriot", "Devil Dinosaur", "Mister Fantastic", "Klaw", "Punisher", "Namor",
    "Strong Guy", "Ant Man", "Lizard", "The Living Tribunal", "Armor", "Sera", "Gorr the God Butcher",
    "Dazzler", "Ronan the Accuser", "Darkhawk", "Hydra Stomper", "Cerebro", "Ozymandias", "Starbrand",
    "Superior Iron Man", "Joaquin Torres Falcon II", "Professor X", "Stardust", "Electro", "War Machine",
    "Mobius M. Mobius", "Ravonna Renslayer", "Black Cat", "Kraven", "Venus", "Sebastian Shaw",
    "Scorpion Brand New Day", "Jeff the Baby Dolphin!?", "Galacta", "Goliath", "Orka", "Mojo", "Ajax",
    "Typhoid Mary", "Man-Thing", "U.S. Agent", "Jack Flag", "Diamondback", "Omega Red", "Colossus", "Caiera",
    "Mercury", "Kingpin", "Makkari", "Goose", "Cull Obsidian", "Ikari",
    "The Infinaut", "Giganto", "Crossbones", "Ebony Maw", "Death", "Sasquatch", "Mockingbird", "Stature", "Wilson Fisk",
}
# Their text can't change anything on the last turn: it's about drawing, the deck, Energy or later turns.
FINISHED = {
    "Thanos", "Agatha Harkness", "Agamotto", "Quicksilver", "Domino", "America Chavez", "Surge", "Kitty Pryde",
    "Magik", "Iceman", "Zabu", "Phastos", "Jubilee Silver Surfer", "Merlin", "Scarlet Witch Queen of Chaos",
    "Superior Spider-Man", "Viv Vision", "King Eitri", "Hope Summers", "Vampire Killmonger",
    "Mister Fantastic First Steps", "Psylocke Fractured Frontier", "Quinjet", "Clea", "She-Hulk",
    "Miles Morales Spider-Man", "Daredevil", "Shadowlands Daredevil", "Korg", "Loki", "Okoye", "Psylocke", "Cloak",
    "Storm", "Hellion", "Rockslide", "Thor", "Agent Venom", "Anti-Venom", "Hydro-Man", "Sauron", "Yondu", "Moira X",
    "Uatu the Watcher", "Howard the Duck", "Wiccan", "Supergiant", "Namorita", "Punisher War Machine",
    "Jean Grey - X-Men", "Professor X - X-Men", "Thaddeus Ross", "Kluh", "Jane Foster Mighty Thor",
}
# An Activate can't be used on the turn its card is played, so from hand these are only their Power.
ACTIVATE = {name for name, kinds in KIND.items() if kinds == ["activate"]} - FINISHED
# These are only their Power, unless their owner moves them.
MOVABLE = {"Nightcrawler", "Vision", "Jeff the Baby Land Shark"}
KNOWN = set(ON_REVEAL).union(*TABLES) | ELSEWHERE | FINISHED | MOVABLE | NO_ABILITY | ACTIVATE
# The engine never moves cards by choice, so the website warns about these.
MOVABLE |= {"Jeff the Baby Dolphin!?", "Spider-Man 2099", "Spider-Punk", "Spider-Man Brand New Day",
            "Sam Wilson Captain America", "Mercury", "Rocket and Groot", "Cloak", "Hellion"}
