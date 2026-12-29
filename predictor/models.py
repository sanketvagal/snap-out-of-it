"""Guess the rest of an opponent's deck from the cards they have shown.

Every model takes a batch of shown cards (queries x cards, 0/1) and returns the chance
that each card is in the deck.
"""
import numpy as np


def one_hot(decks, index):
    out = np.zeros((len(decks), len(index)), dtype=np.float32)
    for row, deck in enumerate(decks):
        out[row, [index[c] for c in deck]] = 1
    return out


def months_before(months, now):
    def number(m):
        return int(m[:4]) * 12 + int(m[5:7])
    return np.array([number(now) - number(m) for m in months], dtype=np.float32)


def next_month(month):
    year, number = int(month[:4]), int(month[5:7])
    return f"{year + number // 12}-{number % 12 + 1:02}"


def training(rows, index, before, half_life):
    """Decks from before a month, and how much each counts. Older decks count less."""
    past = [r for r in rows if r[0] < before]
    age = months_before([month for month, _, _ in past], before)
    posters = np.array([n for *_, n in past], dtype=np.float32)
    return one_hot([deck for _, deck, _ in past], index), posters * 0.5 ** (age / half_life)


def finish(chance, shown):
    """Shown cards are certain. The others must add up to the cards still hidden."""
    hidden = np.where(shown > 0, 0, np.clip(chance, 1e-6, None))
    want = 12 - shown.sum(1, keepdims=True)
    for _ in range(20):                    # scale up without letting a card pass 99.9%
        hidden = np.minimum(hidden * want / hidden.sum(1, keepdims=True), 0.999)
    return np.where(shown > 0, 1, hidden)


class Popularity:
    """Ignores what was shown and guesses the most played cards."""

    def __init__(self, decks, weights):
        self.share = weights @ decks / weights.sum()

    def predict(self, shown):
        return finish(np.tile(self.share, (len(shown), 1)), shown)


class Pairs:
    """Naive Bayes: which cards usually appear next to each shown card."""

    def __init__(self, decks, weights, smooth=5.0):
        self.share = weights @ decks / weights.sum()
        together = (decks * weights[:, None]).T @ decks
        count = weights @ decks
        # chance of seeing row card r in a deck with / without column card c
        have = (together + smooth * self.share[:, None]) / (count[None, :] + smooth)
        lack = ((count[:, None] - together + smooth * self.share[:, None])
                / (weights.sum() - count[None, :] + smooth))
        self.evidence = np.log(np.clip(have, 1e-9, 1)) - np.log(np.clip(lack, 1e-9, 1))

    def predict(self, shown):
        prior = np.clip(self.share, 1e-6, 1 - 1e-6)
        odds = np.log(prior / (1 - prior)) + shown @ self.evidence
        return finish(1 / (1 + np.exp(-np.clip(odds, -30, 30))), shown)


class DeckMatch:
    """Bayes over known decks.

    Assumes the opponent copied a known deck and swapped a share `swap` of its cards for
    other popular ones. Decks that explain the shown cards get more say in the answer.
    `doubt` is how much of the final guess falls back to plain popularity.
    """

    def __init__(self, decks, weights, swap=0.45, doubt=0.1):
        self.decks, self.swap, self.doubt = decks, swap, doubt
        self.prior = np.log(weights / weights.sum())
        self.share = weights @ decks / weights.sum()

    def posterior(self, shown):
        stray = self.swap * np.clip(self.share, 1e-5, None) / 12
        gain = np.log((1 - self.swap) / 12 + stray) - np.log(stray)
        score = self.prior + (shown * gain) @ self.decks.T
        score = np.exp(score - score.max(1, keepdims=True))
        return score / score.sum(1, keepdims=True)

    def predict(self, shown):
        match = self.posterior(shown) @ self.decks
        return finish((1 - self.doubt) * match + self.doubt * self.share, shown)

    def sample(self, shown, count, rng):
        """Possible sets of hidden cards, as lists of card numbers."""
        with np.errstate(all="ignore"):    # numpy on Macs warns about correct results here
            chance = self.posterior(shown[None])[0].astype(np.float64)
        seen, popular = np.flatnonzero(shown), np.cumsum(self.share, dtype=np.float64)
        picks = []
        for deck in rng.choice(len(chance), count, p=chance / chance.sum()):
            hidden = rng.permutation(np.setdiff1d(np.flatnonzero(self.decks[deck]), seen))[:12 - len(seen)]
            for i in np.flatnonzero(rng.random(len(hidden)) < self.doubt):
                card = hidden[i]
                while card in seen or card in hidden:
                    card = np.searchsorted(popular, rng.random() * popular[-1], "right")
                hidden[i] = card
            picks.append([int(c) for c in hidden])
        return picks


class Archetypes:
    """The scoring rule SnapCompanion uses, on archetypes found with k-means.

    The app gets its archetypes from MarvelSnap.pro, so this tests its rule, not the app.
    """

    def __init__(self, decks, weights, k=80, seed=0):
        rng = np.random.default_rng(seed)
        self.share = weights @ decks / weights.sum()
        idf = np.log(1 / np.clip(self.share, 1e-5, None))
        points = decks * idf
        points /= np.linalg.norm(points, axis=1, keepdims=True)
        centers = points[rng.choice(len(points), k, replace=False, p=weights / weights.sum())]
        for _ in range(25):
            group = (points @ centers.T).argmax(1)
            member = np.eye(k, dtype=np.float32)[group] * weights[:, None]
            centers = member.T @ points
            centers /= np.clip(np.linalg.norm(centers, axis=1, keepdims=True), 1e-9, None)
        self.weight = member.T @ decks / np.clip(member.sum(0)[:, None], 1e-9, None)
        self.weight[self.weight < 0.1] = 0          # an archetype lists its usual cards only

    def predict(self, shown):
        listed = (self.weight > 0).astype(np.float32)
        evidence = shown @ (self.weight / np.clip(listed.sum(0), 1, None)).T
        fits = shown @ listed.T * 2 >= shown.sum(1, keepdims=True)
        evidence = np.where(fits, evidence, 0)
        best = np.argsort(-evidence, axis=1)[:, :3]
        keep = np.zeros_like(evidence)
        np.put_along_axis(keep, best, np.take_along_axis(evidence, best, 1), 1)
        total = keep.sum(1, keepdims=True)
        mix = keep @ self.weight / np.clip(total, 1e-9, None)
        return finish(np.where(total > 0, 0.95 * mix + 0.05 * self.share, self.share), shown)
