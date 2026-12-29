"""What opponent cards do when they reveal.

Each function gets the game, the location and the card. Texts are from the Kaggle card file,
December 2026. Cards that aren't here count at printed Power.
"""
from .engine import ME, OPP, Unit

ON_REVEAL = {}


def card(name):
    def save(effect):
        ON_REVEAL[name] = effect
        return effect
    return save


def allies(game, loc, unit):
    return [u for u in game.seen(OPP, loc) if u is not unit]


def others(loc):
    return [l for l in range(3) if l != loc]


def lowest(game, side, loc, skip=None):
    """The weakest revealed card here by shown Power."""
    here = [(p, u) for u, p in game.shown(side, loc) if u is not skip]
    low = min((p for p, _ in here), default=None)
    return game.luck.choice([u for p, u in here if p == low]) if here else None


# --- Power ---
@card("Black Panther")
def _(game, loc, unit):
    unit.power *= 2


@card("Spectrum")
def _(game, loc, unit):
    for _, ally in game.everyone(OPP):
        ally.power += 2 * game.is_ongoing(ally)


@card("Silver Surfer")
def _(game, loc, unit):
    for _, ally in game.everyone(OPP):
        ally.power += 2 * (ally is not unit and ally.cost == 3)


@card("Ironheart")
def _(game, loc, unit):
    team = [u for _, u in game.everyone(OPP) if u is not unit]
    for ally in game.luck.sample(team, min(2, len(team))):
        ally.power += 3


@card("Hazmat")
def _(game, loc, unit):
    for side in (ME, OPP):
        for _, other in game.everyone(side):
            other.power -= other is not unit


@card("Wolfsbane")
def _(game, loc, unit):
    unit.power += 2 * len(allies(game, loc, unit))


@card("Gilgamesh")
def _(game, loc, unit):
    unit.power += sum(u.power > u.base for _, u in game.everyone(OPP) if u is not unit)


@card("Taskmaster")
def _(game, loc, unit):
    if game.opp_last:
        unit.power = game.opp_last.power


@card("Shadow King")
def _(game, loc, unit):
    for side in (ME, OPP):
        for other in game.seen(side, loc):
            other.power = other.base


# --- adding cards ---
def add_elsewhere(name, power, copies=1):
    def effect(game, loc, unit):
        for to in others(loc):
            for _ in range(copies):
                game.add(OPP, to, name, power)
    return effect


ON_REVEAL["Doctor Doom"] = add_elsewhere("DoomBot", 5)
ON_REVEAL["Ultron"] = add_elsewhere("Drone", 2, 4)


@card("White Tiger")
def _(game, loc, unit):
    spots = game.elsewhere(OPP, loc)
    if spots:
        game.add(OPP, game.luck.choice(spots), "Tiger", 10)


@card("Brood")
def _(game, loc, unit):
    for _ in range(2):
        game.add(OPP, loc, "Broodling", unit.power)


@card("Mister Sinister")
def _(game, loc, unit):
    game.add(OPP, loc, "Sinister Clone", unit.power)


@card("Arnim Zola")
def _(game, loc, unit):
    team = allies(game, loc, unit)
    if team:
        ally = game.luck.choice(team)
        game.destroy(OPP, loc, ally)
        if ally not in game.board[OPP][loc]:
            for to in others(loc):
                game.add(OPP, to, ally.name, ally.power, ally.cost, ally.text)


@card("Anti-Polar Magneto")
def _(game, loc, unit):
    for to in others(loc):
        options = [c for c in game.opp_hand if c[1] in (3, 4)]
        if options and game.room(OPP, to):
            name, cost, power = game.luck.choice(options)
            game.opp_hand.remove((name, cost, power))
            game.add(OPP, to, name, power, cost)


# --- discarding and bringing back ---
@card("M.O.D.O.K.")
def _(game, loc, unit):
    for held in list(game.opp_hand):
        game.opp_discard(held)


@card("Blade")
def _(game, loc, unit):
    if game.opp_hand:
        game.opp_discard(game.opp_hand[-1])


def discard_by(value, count=1):
    def effect(game, loc, unit):
        for _ in range(count):
            if game.opp_hand:
                game.opp_discard(max(game.opp_hand, key=value))
    return effect


ON_REVEAL["Lady Sif"] = discard_by(lambda c: c[1])
ON_REVEAL["Sword Master"] = discard_by(lambda c: c[2])
ON_REVEAL["Colleen Wing"] = discard_by(lambda c: -c[1])


@card("Corvus Glaive")
def _(game, loc, unit):
    for held in game.luck.sample(game.opp_hand, min(2, len(game.opp_hand))):
        game.opp_discard(held)


@card("Gambit")
def _(game, loc, unit):
    enemies = game.everyone(ME)
    if game.opp_hand and game.opp_discard(game.luck.choice(game.opp_hand)) and enemies:
        game.destroy(ME, *game.luck.choice(enemies))


def bring_back(game, held, to, power=None):
    if game.room(OPP, to):
        game.opp_pile.remove(held)
        game.add(OPP, to, held[0], held[2] if power is None else power, held[1])


@card("Ghost Rider")
def _(game, loc, unit):
    if game.opp_pile:
        bring_back(game, game.luck.choice(game.opp_pile), loc)


@card("Khonshu")
def _(game, loc, unit):
    spots = game.elsewhere(OPP, loc)
    if game.opp_pile and spots:
        bring_back(game, game.luck.choice(game.opp_pile), game.luck.choice(spots), 5)


@card("Hela")
def _(game, loc, unit):
    for cost in sorted({c[1] for c in game.opp_pile}):
        spots = [l for l in range(3) if game.room(OPP, l)]
        if spots:
            bring_back(game, game.luck.choice([c for c in game.opp_pile if c[1] == cost]), game.luck.choice(spots))


# --- destroying and moving ---
@card("Shang-Chi")
def _(game, loc, unit):
    big = [u for u, power in game.shown(ME, loc) if power >= 10]
    if big:
        game.destroy(ME, loc, game.luck.choice(big))


@card("Killmonger")
def _(game, loc, unit):
    for side in (ME, OPP):
        for place, other in game.everyone(side):
            if other.cost == 1:
                game.destroy(side, place, other)


@card("Deathlok")
def eat(game, loc, unit):
    """Returns the Power of each ally destroyed here."""
    eaten = []
    for ally in allies(game, loc, unit):
        game.destroy(OPP, loc, ally)
        if ally not in game.board[OPP][loc]:
            eaten.append(ally.power)
    return eaten


@card("Carnage")
def _(game, loc, unit):
    unit.power += 2 * len(eat(game, loc, unit))


@card("Venom")
def _(game, loc, unit):
    unit.power += sum(eat(game, loc, unit))


@card("Destroyer")
def _(game, loc, unit):
    for place, ally in game.everyone(OPP):
        if place != loc:
            game.destroy(OPP, place, ally)


@card("Galactus")
def _(game, loc, unit):
    mine, theirs = map(sum, game.powers(loc))
    if theirs > mine and len(game.board[OPP][loc]) == 1:
        for place in others(loc):
            game.gone.add(place)
            game.board[ME][place], game.board[OPP][place] = [], []


@card("Magneto")
def _(game, loc, unit):
    for place, enemy in game.everyone(ME):
        if place != loc and enemy.cost in (3, 4):
            game.move(ME, place, enemy, loc)


@card("Aero")
def _(game, loc, unit):
    for place, enemy in game.everyone(ME):
        if enemy is game.my_last and place != loc:
            game.move(ME, place, enemy, loc)


@card("Stegron")
def _(game, loc, unit):
    enemies = game.seen(ME, loc)
    if enemies and loc < 2:
        game.move(ME, loc, game.luck.choice(enemies), loc + 1)


@card("Heimdall")
def _(game, loc, unit):
    for place in (1, 2):
        for ally in game.seen(OPP, place):
            if ally is not unit:
                game.move(OPP, place, ally, place - 1)


def switch_sides(game, loc, unit):
    if game.room(ME, loc):
        game.board[OPP][loc].remove(unit)
        game.board[ME][loc].append(unit)


@card("Hobgoblin")
def _(game, loc, unit):
    if unit in game.board[OPP][loc]:
        switch_sides(game, loc, unit)


@card("Viper")
def _(game, loc, unit):
    ally = lowest(game, OPP, loc, unit)
    if ally:
        switch_sides(game, loc, ally)


# --- card text ---
@card("Enchantress")
def _(game, loc, unit):
    for side in (ME, OPP):
        for other in game.seen(side, loc):
            if game.is_ongoing(other):
                other.text = ""


@card("Rogue")
def _(game, loc, unit):
    enemies = [u for u in game.seen(ME, loc) if game.is_ongoing(u)]
    if enemies:
        enemy = game.luck.choice(enemies)
        unit.text, enemy.text = enemy.text, ""


@card("Red Guardian")
def _(game, loc, unit):
    enemy = lowest(game, ME, loc)
    if enemy:
        enemy.power -= 2
        enemy.text = ""


@card("Alioth")
def _(game, loc, unit):
    for enemy in game.board[ME][loc]:
        if not enemy.revealed:
            enemy.text = ""


@card("Mystique")
def _(game, loc, unit):
    if game.opp_last and game.is_ongoing(game.opp_last):
        unit.text = game.opp_last.text


@card("Absorbing Man")
def _(game, loc, unit):
    if game.opp_last and game.opp_last.text in ON_REVEAL and game.opp_last.text != "Absorbing Man":
        unit.text = game.opp_last.text
        ON_REVEAL[unit.text](game, loc, unit)


@card("Odin")
def _(game, loc, unit):
    for ally in allies(game, loc, unit):
        if ally.text != "Odin":
            game.trigger(OPP, loc, ally)
