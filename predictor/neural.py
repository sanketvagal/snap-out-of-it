"""A small neural network that fills in the hidden part of a deck, in plain numpy.

It sees some cards of a real deck and learns to name the others. One hidden layer, trained
with Adam. The input is the shown cards and how many there are.

The defaults had the lowest log loss on August 2026 decks out of about 20 settings I tried.
"""
import numpy as np

from .models import DeckMatch, finish


class Network:
    def __init__(self, cards, width, share, rng):
        self.weights = [
            rng.normal(0, 1 / np.sqrt(12), (cards + 1, width)).astype(np.float32), np.zeros(width, np.float32),
            np.zeros((width, cards), np.float32), np.log(share / (1 - share)).astype(np.float32)]

    def forward(self, shown, keep=None):
        seen = np.hstack([shown, shown.sum(1, keepdims=True) / 12])
        a, b, c, d = self.weights
        hidden = np.maximum(seen @ a + b, 0)
        if keep is not None:
            hidden *= keep
        return seen, hidden, hidden @ c + d

    def gradients(self, shown, truth, keep=None):
        """Log loss of the hidden cards per deck, and how it changes with each weight."""
        seen, hidden, odds = self.forward(shown, keep)
        chance = 1 / (1 + np.exp(-odds))
        loss = ((np.logaddexp(0, odds) - truth * odds) * (1 - shown)).sum() / len(shown)
        back = (chance - truth) * (1 - shown) / len(shown)
        into = (back @ self.weights[2].T) * (hidden > 0)
        if keep is not None:
            into *= keep
        return loss, [seen.T @ into, into.sum(0), hidden.T @ back, back.sum(0)]


class Neural:
    """Same interface as the other models. `swap` is the share of cards changed in training decks."""

    def __init__(self, decks, weights, width=512, swap=0.05, dropout=0.3, decay=0.3, steps=3500, batch=512,
                 rate=2e-3, seed=0):
        rng = np.random.default_rng(seed)
        share = np.clip(weights @ decks / weights.sum(), 1e-5, 1 - 1e-5)
        lists = np.nonzero(decks)[1].reshape(-1, 12)
        upto, popular = np.cumsum(weights, dtype=np.float64), np.cumsum(share, dtype=np.float64)
        self.net = net = Network(decks.shape[1], width, share, rng)
        speed = [np.zeros_like(w) for w in net.weights]
        size = [np.zeros_like(w) for w in net.weights]
        for step in range(1, steps + 1):
            rows = np.searchsorted(upto, rng.random(batch) * upto[-1], "right")
            cards = lists[rows].copy()
            other = rng.random(cards.shape) < swap
            cards[other] = np.searchsorted(popular, rng.random(other.sum()) * popular[-1], "right")
            truth = np.zeros((batch, decks.shape[1]), np.float32)
            np.put_along_axis(truth, cards, 1, 1)
            first = rng.random(cards.shape).argsort(1) < rng.integers(0, 10, (batch, 1))    # show 0 to 9
            shown = np.zeros_like(truth)
            line, spot = np.nonzero(first)
            shown[line, cards[line, spot]] = 1
            keep = (rng.random((batch, width)) >= dropout).astype(np.float32) / (1 - dropout)
            _, slopes = net.gradients(shown, truth, keep)
            now = rate * min(step / 200, 1) * (1 + np.cos(np.pi * step / steps)) / 2
            for w, g, v, s in zip(net.weights, slopes, speed, size):
                v += 0.1 * (g - v)
                s += 0.001 * (g * g - s)
                w -= now * (v / (1 - 0.9 ** step)) / (np.sqrt(s / (1 - 0.999 ** step)) + 1e-8)
                if w.ndim == 2:
                    w -= now * decay * w

    def predict(self, shown):
        return finish(1 / (1 + np.exp(-self.net.forward(shown)[2])), shown)


class Both:
    """The network and DeckMatch averaged as log odds. They make different mistakes."""

    def __init__(self, decks, weights, network=None, trust=0.6):
        self.match, self.network, self.trust = DeckMatch(decks, weights), network or Neural(decks, weights), trust

    def predict(self, shown):
        def odds(model):
            chance = np.clip(model.predict(shown), 1e-6, 1 - 1e-6)
            return np.log(chance / (1 - chance))
        mix = self.trust * odds(self.network) + (1 - self.trust) * odds(self.match)
        return finish(1 / (1 + np.exp(-mix)), shown)
