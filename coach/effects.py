"""What cards do when they reveal, for either player.

Each function gets the game, who played the card, the location and the card. game.pick makes the
random choices: mine are all played out, theirs come from the seed. Texts are from the Kaggle card file,
December 2026. Cards that aren't here count at printed Power.
"""
from .cards import NO_ABILITY
from .engine import ME, OPP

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
    unit.power *= 2


@card("Spectrum")
def _(game, side, loc, unit):
    for _, ally in game.everyone(side):
        ally.power += 2 * game.is_ongoing(ally)


@card("Silver Surfer")
def _(game, side, loc, unit):
    for _, ally in game.everyone(side):
        ally.power += 2 * (ally is not unit and ally.cost == 3)


@card("Ironheart")
def _(game, side, loc, unit):
    for ally in game.pick_some(side, [u for _, u in game.everyone(side) if u is not unit], 2):
        ally.power += 3


@card("Hazmat")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for _, other in game.everyone(either):
            other.power -= other is not unit


@card("Wolfsbane")
def _(game, side, loc, unit):
    unit.power += 2 * len(allies(game, side, loc, unit))


@card("Gilgamesh")
def _(game, side, loc, unit):
    unit.power += sum(u.power > u.base for _, u in game.everyone(side) if u is not unit)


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
            game.add(side, to, name, power, cost)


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
        game.add(side, to, name, own if power is None else power, cost)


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
    unit.power += 2 * len(eat(game, side, loc, unit))


@card("Venom")
def _(game, side, loc, unit):
    unit.power += sum(eat(game, side, loc, unit))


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


def switch_sides(game, side, loc, unit):
    if game.room(1 - side, loc):
        game.board[side][loc].remove(unit)
        game.board[1 - side][loc].append(unit)


@card("Hobgoblin")
def _(game, side, loc, unit):
    if unit in game.board[side][loc]:
        switch_sides(game, side, loc, unit)


@card("Viper")
def _(game, side, loc, unit):
    ally = lowest(game, side, side, loc, unit)
    if ally:
        switch_sides(game, side, loc, ally)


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
        enemy.power -= 2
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


# Cards whose text isn't in ON_REVEAL but is in engine.py or opponent.py.
ELSEWHERE = {
    "Wong", "Cosmo", "Red Skull", "Morbius", "Knull", "Onslaught", "Iron Man", "Blue Marvel", "Ka-Zar",
    "Captain America", "Patriot", "Devil Dinosaur", "Mister Fantastic", "Klaw", "Punisher", "Namor",
    "Strong Guy", "Ant Man", "Lizard", "The Living Tribunal", "Armor", "Sera",
    "Isca the Unbeaten", "Adam Warlock", "Attuma", "Dracula", "Black Cat", "Swarm", "Apocalypse", "Weapon H",
    "Proxima Midnight", "The Infinaut", "Giganto", "Crossbones", "Death",
}
KNOWN = set(ON_REVEAL) | ELSEWHERE | NO_ABILITY
