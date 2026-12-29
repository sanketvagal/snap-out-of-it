"""Every released location, sorted by what it can still do on turn 6 or later.

Names from snap.fan/locations on 2026-12-28.
"""
import difflib

# Can still change the last turn. The rules are in engine.py.
ACTIVE = {
    # where cards can be played
    "Sanctum Sanctorum", "Flooded", "Kyln", "The Vault", "Pit of Exile", "Hellfire Club",
    "The Big House", "Crimson Cosmos", "The Space Throne", "Brooklyn Bridge", "Morag", "Eternals' Ark",
    # what cards cost
    "Elysium", "Titan", "Utopia", "Round Table",
    # as a card is played here
    "Altar of Death", "Death's Domain", "Danger Room", "Shuri's Lab", "Quantum Realm", "Luke's Bar",
    "Spider Island", "Bar Sinister", "Sinister London", "Cloning Vats", "Asteroid M", "Josie's",
    "Proscenium", "Our Lady of Saints", "Fisk Tower", "K'un-Lun", "Island Prison",
    # card text rules
    "Kamar-Taj", "Knowhere", "Deep Space", "Isle of Silence", "Onslaught's Citadel", "Tokyo 2099", "Wakanda",
    # Power
    "Atlantis", "Xandar", "Nidavellir", "Necrosha", "Negative Zone", "Sewer System", "Lake Hellas",
    "Throne of Doom", "Monster Metropolis", "Throne Room", "Washington D.C.", "Smithsonian Museum",
    # who wins
    "Mojoworld", "Baxter Building", "Crown City", "The Nexus", "Bar With No Name", "Cancun",
    # end of turn
    "Boardwalk", "Muir Island", "Jotunheim", "Ta Lo", "Yggdrasil", "Madripoor", "Warrior Falls", "Great Web",
}
# Works once per player, then stops. Mark it used with Turn.used.
ONE_TIME = {"Vormir", "Aunt May's", "Castle Zemo", "Crimson Citadel", "Clubhouse"}
ACTIVE |= ONE_TIME

# Already happened, or only changes Energy, draws or later turns: set up the board as you see it.
DONE = {
    "Asgard", "Asgard Besieged", "Astral Plane", "Attilan", "Avengers Compound", "The Bifrost", "Camelot",
    "Camp Lehigh", "Castle Blackstone", "Cave of The Dragon", "Celestial Burial Ground", "Celestial Circuit",
    "Central Park", "Chronosphere Sphinx", "Collapsed Mine", "Daily Bugle", "Destroyed Mansion", "District X",
    "Dream Dimension", "Ebonshire", "Empire State University", "Essex's Lab", "Eternity Range", "F.E.A.S.T.",
    "Flooding", "Fractured Frontier", "Fractured Outpost", "Gamma Lab", "Genosha", "Grand Central",
    "Great Portal", "Hala", "Hell's Kitchen", "Hotel Inferno", "Jean Grey School", "Klyntar", "Krakoa", "Kvch",
    "Lamentis-1", "Lechuguilla", "Lemuria", "Limbo", "Los Diablos Base", "Milano", "Mindscape",
    "Miniaturized Lab", "Mirror Dimension", "Monster Island", "Mount Vesuvius", "Murderworld", "Niamh's Lake",
    "Nova Roma", "Olympia", "Oscorp Tower", "Parker Industries", "Pet Mansion", "Pizza Place",
    "Project Pegasus", "Reed's Lab", "Rocket Pad", "Ruins", "Sakaar", "Sakaar Grand Prix", "Sanctuary II",
    "Savage Land", "The Seventh Cosmos", "Shadowland", "Sokovia", "Star Brand Crater", "Stark Industries",
    "Stark Island", "Stark Tower", "Starlight Citadel", "Strange Academy", "Subterranea", "The Superflow",
    "Survivors' Camp", "Taco Truck", "The Hub", "The Ice Box", "The Peak", "Thunderbolts Tower",
    "Time Theater", "Tinkerer's Workshop", "The Triskelion", "Valhalla", "Valley Of The Hand",
    "Vibranium Mines", "Wakandan Embassy", "Weapon X Facility", "Weirdworld", "Westview", "White Hot Room",
    "White Palace", "World Forge", "Worldship", "X-Mansion", "X-Mansion Ruins", "Zenn-La",
}

# These raise an error, with the reason.
UNSUPPORTED = {
    "Black Vortex": "turns a card into a random 6-Cost card",
    "Tarnax IV": "turns cards into random cards",
    "Quantum Tunnel": "swaps cards with the deck, which the solver can't see",
    "Otto's Lab": "pulls a card from the enemy hand",
    "The Abbey": "draws a card, and the solver can't see the deck",
    "The Raft": "adds a random card to hand",
    "Sacred Timeline": "copies the opening hand, which the solver can't see",
    "Sanctum Infinitum": "holds a card the solver can't see",
    "Noor Dimension": "adds a card that isn't in cards.py to hand",
    "Orchis Forge": "adds a card that isn't in cards.py to hand",
    "Machineworld": "adds cards to the enemy hand",
    "Pyramid of Rama-Tut": "adds a card that isn't in cards.py to hand",
    "Hospice": "needs the history of every Power change",
    "Panoptichron": "needs to know which cards were created",
    "The Sandbar": "needs to know which cards were created",
    "Mosh Pit": "needs the row each card sits in",
    "New York": "needs moving cards between locations",
    "Dark Dimension": "reveals after the game ends, order unconfirmed",
    "Rickety Bridge": "unclear if it counts one side or both",
    "The Deadlands": "Horde is not modelled",
    "Undead Metropolis": "Horde is not modelled",
    "Ego": "plays your cards for you",
    "Yashida Stronghold": "no text on the source page",
    "TVA": "ends the game before turn 6",
    "Sandcastle": "ends the game before turn 6",
}


def check(name):
    if name in UNSUPPORTED:
        raise ValueError(f"{name} is not supported: {UNSUPPORTED[name]}")
    if name not in ACTIVE and name not in DONE:
        near = difflib.get_close_matches(name, ACTIVE | DONE | set(UNSUPPORTED), 1)
        raise ValueError(f"Unknown location {name!r}" + (f", did you mean {near[0]!r}?" if near else ""))
