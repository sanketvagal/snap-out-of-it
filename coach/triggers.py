"""What cards do when something happens: destroyed, discarded, moved, a card played, turn over.

Each table maps a card's name to its rule. effects.py has the On Reveal abilities.
"""
from .cards import HAS_REVEAL
from .engine import ME, MIDDLE, OPP, SLOTS, UNKNOWN, leader

ON_DESTROY, ON_DISCARD, ON_MOVE, AFTER_PLAY, END_OF_TURN, END_OF_GAME = {}, {}, {}, {}, {}, {}


def rule(table, *names):
    def save(effect):
        table.update(dict.fromkeys(names, effect))
        return effect
    return save


def open_spots(game, side):
    return [l for l in range(3) if game.room(side, l)]


# --- destroyed: (game, side, loc, unit), after the card has left the board ---
@rule(ON_DESTROY, "Wolverine", "X-23")
def _(game, side, loc, unit):
    regenerate(game, side, unit.name, unit.power, unit.cost)


def regenerate(game, side, name, power, cost):
    spots = open_spots(game, side)
    if spots:
        game.add(side, game.pick(side, spots), name, power + 2 * (name == "Wolverine"), cost)


@rule(ON_DESTROY, "Deadpool")
def _(game, side, loc, unit):
    game.take(side, (unit.name, unit.cost, unit.power * 2))


@rule(ON_DESTROY, "Bucky Barnes")
def _(game, side, loc, unit):
    game.add(side, loc, "Winter Soldier", 8, 2)


@rule(ON_DESTROY, "Nova")
def _(game, side, loc, unit):
    for _, ally in game.everyone(side):
        game.boost(ally, 1)


@rule(ON_DESTROY, "Nimrod")
def _(game, side, loc, unit):
    for to in range(3):
        if to != loc:
            game.add(side, to, unit.name, unit.power, unit.cost)


@rule(ON_DESTROY, "Marrow")
def _(game, side, loc, unit):
    split(game, side)


def split(game, side):
    """Marrow: 7 separate points, each to a random enemy."""
    enemies = [u for _, u in game.everyone(1 - side)]
    for _ in range(7 if enemies else 0):
        game.boost(game.luck.choice(enemies), -1)      # too many ways to play them all out


# --- discarded: (game, side, card), after the card has left the hand ---
@rule(ON_DISCARD, "Apocalypse")
def _(game, side, card):
    game.take(side, (card[0], card[1], card[2] + 4))


@rule(ON_DISCARD, "Weapon H")
def _(game, side, card):
    game.take(side, (card[0], max(card[1] - 2, 0), card[2]))


@rule(ON_DISCARD, "Proxima Midnight")
def _(game, side, card):
    spots = open_spots(game, side)
    if spots:
        game.add(side, min(spots, key=lambda l: sum(game.powers(l)[side])), card[0], card[2], card[1])
    else:
        game.piles[side].append(card)


@rule(ON_DISCARD, "Swarm")
def _(game, side, card):
    game.piles[side].append(card)
    for _ in range(2):
        game.take(side, (card[0], 0, card[2]))


@rule(ON_DISCARD, "Wolverine", "X-23")
def _(game, side, card):
    if open_spots(game, side):
        regenerate(game, side, card[0], card[2], card[1])
    else:
        game.piles[side].append(card)


@rule(ON_DISCARD, "Marrow")
def _(game, side, card):
    game.piles[side].append(card)
    split(game, side)


@rule(ON_DISCARD, "Scorn")
def _(game, side, card):
    game.take(side, (card[0], card[1], card[2] + 2))
    allies = [u for _, u in game.everyone(side)]
    if allies:
        game.boost(game.pick(side, allies), 2)


# --- moved: (game, side, start, unit, to) ---
@rule(ON_MOVE, "Vulture")
def _(game, side, start, unit, to):
    game.boost(unit, 4)


@rule(ON_MOVE, "Human Torch")
def _(game, side, start, unit, to):
    game.boost(unit, unit.power)


@rule(ON_MOVE, "Dagger")
def _(game, side, start, unit, to):
    game.boost(unit, 2 * len(game.seen(1 - side, to)))


@rule(ON_MOVE, "Multiple Man")
def _(game, side, start, unit, to):
    game.add(side, start, unit.name, unit.power, unit.cost)


@rule(ON_MOVE, "Spider-Man 2099")
def _(game, side, start, unit, to):
    enemies = game.seen(1 - side, to)
    if enemies:
        game.boost(game.pick(side, enemies), -3)


@rule(ON_MOVE, "Spider-Punk")
def _(game, side, start, unit, to):
    enemies = game.shown(1 - side, to)
    if enemies:
        top = max(p for _, p in enemies)
        game.boost(game.pick(side, [u for u, p in enemies if p == top]), -2)
        game.boost(unit, 2)


@rule(ON_MOVE, "Spider-Man Brand New Day")
def _(game, side, start, unit, to):
    allies = [u for u in game.board[side][to] if u is not unit]
    if allies:
        game.boost(game.pick(side, allies), 1)


# --- after a card is played: (game, side, at, unit, loc, card). `unit` at `at` sees `card` played at `loc` ---
@rule(AFTER_PLAY, "Bishop")
def _(game, side, at, unit, loc, card):
    if card.side == side:
        game.boost(unit, 1)


@rule(AFTER_PLAY, "Angela")
def _(game, side, at, unit, loc, card):
    if card.side == side and at == loc:
        game.boost(unit, 1)


@rule(AFTER_PLAY, "Elsa Bloodstone")
def _(game, side, at, unit, loc, card):
    if card.side == side and len(game.seen(side, loc)) == SLOTS:
        game.boost(card, 2)


@rule(AFTER_PLAY, "Agony")
def _(game, side, at, unit, loc, card):
    if card.side == side and at == loc:
        game.board[side][at].remove(unit)
        game.boost(card, unit.power)


@rule(AFTER_PLAY, "Silk")
def _(game, side, at, unit, loc, card):
    spots = game.exits(side, at)
    if at == loc and spots:
        game.move(side, at, unit, game.pick(side, spots))


@rule(AFTER_PLAY, "Werewolf By Night")
def _(game, side, at, unit, loc, card):
    if card.side == side and at != loc and card.text in HAS_REVEAL:
        game.move(side, at, unit, loc)
        if unit in game.board[side][loc]:
            game.boost(unit, 2)


@rule(AFTER_PLAY, "Hawkeye")
def _(game, side, at, unit, loc, card):
    if card.side == side and at == loc and unit is game.waiting[side]:
        game.waiting[side] = None          # only counts once
        game.boost(unit, 4)


@rule(AFTER_PLAY, "Echo")
def _(game, side, at, unit, loc, card):
    if card.side != side and at == loc and game.is_ongoing(card):
        card.text = ""


# --- end of turn: (game, side, loc, unit) ---
@rule(END_OF_TURN, "Isca the Unbeaten")
def _(game, side, loc, unit):
    if game.lead(side, loc) < 0:
        game.boost(unit, unit.power)


@rule(END_OF_TURN, "Adam Warlock")
def _(game, side, loc, unit):
    if game.lead(side, loc) <= 0:
        game.boost(unit, 1)
    else:
        game.take(side, UNKNOWN)


@rule(END_OF_TURN, "Attuma")
def _(game, side, loc, unit):
    shown = dict(game.shown(side, loc))
    weaker = [u for u, p in shown.items() if p < shown[unit]]
    if weaker:
        game.destroy(side, loc, game.pick(side, weaker))


@rule(END_OF_TURN, "Sunspot")
def _(game, side, loc, unit):
    game.boost(unit, game.unspent[side])


@rule(END_OF_TURN, "Red Hulk")
def _(game, side, loc, unit):
    if game.unspent[1 - side] > 0:
        game.boost(unit, 3)


@rule(END_OF_TURN, "Marvel Boy")
def _(game, side, loc, unit):
    for ally in game.pick_some(side, [u for _, u in game.everyone(side) if u.cost == 1], 3):
        game.boost(ally, 1)


@rule(END_OF_TURN, "Mary Jane")
def _(game, side, loc, unit):
    for _, ally in game.everyone(side):
        if ally.moved and ally is not unit:
            game.boost(ally, 1)


@rule(END_OF_TURN, "Tarantula")
def _(game, side, loc, unit):
    if game.has_strongest(side):
        game.boost(unit, 1)
        hand = game.hands[side]
        for i in game.pick_some(side, range(len(hand)), 2):
            name, cost, power = hand[i]
            hand[i] = name, cost, power + 1


@rule(END_OF_TURN, "The Thing First Steps")
def _(game, side, loc, unit):
    game.boost(unit, 2)
    if len(game.board[side][loc]) == SLOTS:
        own = dict(game.shown(side, loc))[unit]
        weaker = [u for u, p in game.shown(1 - side, loc) if p < own]
        if weaker:
            game.destroy(1 - side, loc, game.pick(side, weaker))


@rule(END_OF_TURN, "Hellcow Fractured Frontier")
def _(game, side, loc, unit):
    for either in (ME, OPP):
        for other in game.seen(either, loc):
            if other is not unit:
                game.boost(other, -1)
    for ally, power in game.shown(side, loc):
        if ally is not unit and power <= 0:
            game.destroy(side, loc, ally)


# --- end of game: (game, side, loc, unit) ---
@rule(END_OF_GAME, "Dracula")
def _(game, side, loc, unit):
    hand = game.hands[side]
    if hand:
        i = game.pick(side, range(len(hand)))
        power = hand[i][2]
        if game.discard(side, i):
            game.boost(unit, power)


@rule(END_OF_GAME, "Captain Marvel")
def _(game, side, loc, unit):
    def winning():
        return leader(game.totals(), game.turn.locations) == (1 if side == ME else -1)
    if winning() or game.place(loc) == "Island Prison":
        return
    here = game.board[side][loc]
    for to in range(3):
        if to != loc and game.space(side, to):
            at = here.index(unit)
            here.remove(unit)
            game.board[side][to].append(unit)
            if winning():
                return
            game.board[side][to].remove(unit)
            here.insert(at, unit)


# --- second batch ---
@rule(ON_DESTROY, "Sabretooth")
def _(game, side, loc, unit):
    game.take(side, (unit.name, 0, unit.power))


@rule(ON_DESTROY, "Headpool")
def _(game, side, loc, unit):
    game.take(side, (unit.name, unit.cost, unit.power))
    game.boost_hand(side, 1)


@rule(ON_DESTROY, "Uncle Ben")
def _(game, side, loc, unit):
    game.add(side, loc, "Spider-Man", 4, 2)


@rule(AFTER_PLAY, "Titania")
def _(game, side, at, unit, loc, card):
    if at == loc:
        game.switch_sides(at, unit)


@rule(AFTER_PLAY, "Surtur")
def _(game, side, at, unit, loc, card):
    if card.side == side and card.power >= 10:
        game.boost(unit, 2)


@rule(AFTER_PLAY, "Topaz")
def _(game, side, at, unit, loc, card):
    if card.side == side and at == loc != MIDDLE:
        game.move(side, loc, card, MIDDLE)


@rule(AFTER_PLAY, "Rocket and Groot")
def _(game, side, at, unit, loc, card):
    if card.side != side and at == loc:
        game.boost(card, -1)
        game.boost(unit, 1)


@rule(END_OF_TURN, "Havok")
def _(game, side, loc, unit):
    game.boost(unit, 3)


@rule(END_OF_TURN, "Thena")
def _(game, side, loc, unit):
    game.boost(unit, 3 * (game.played[side] == 2))


@rule(END_OF_TURN, "Moondragon")
def _(game, side, loc, unit):
    game.boost(unit, 2 * (game.played[side] == 1 and game.unspent[side] <= 0))


@rule(END_OF_TURN, "Human Torch First Steps")
def _(game, side, loc, unit):
    game.boost(unit, unit.power if len(game.board[side][loc]) == SLOTS else 1)


@rule(END_OF_TURN, "Lockheed")
def _(game, side, loc, unit):
    enemies = game.seen(1 - side, loc)
    if enemies and any(u.fresh and u.cost == 1 for _, u in game.everyone(side)):
        game.boost(game.pick(side, enemies), -2)


@rule(END_OF_TURN, "Zombie Power Man")
def _(game, side, loc, unit):
    if game.lead(side, loc) > 0 and game.hands[side]:
        game.discard(side, 0)


TABLES = (ON_DESTROY, ON_DISCARD, ON_MOVE, AFTER_PLAY, END_OF_TURN, END_OF_GAME)
