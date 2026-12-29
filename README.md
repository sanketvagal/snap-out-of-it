# Snap Out of It

A solver for the last turn of a Marvel Snap match. You give it the board and your hand. It
tries every legal play and ranks them by win chance.

I was playing with an AI chatbot as my coach. On turn 6 it told me to give up the middle, and I
lost that location 11-4 and the match with it. The same cards played in the middle would have
won it 14-11. That turn is saved in `coach/match4.py`. The solver finds the winning play when
M.O.D.O.K. is on its list of possible replies.

## The website

`web/` lets you play the turn I lost, see what my opponent did, and ask the solver for a better
play. It runs in the browser, with no server.

```
cd web
npm install
npm run dev
npm test
```

It uses TypeScript, Preact and Vite. The rules are written twice, in Python and in TypeScript, so
`python3 -m coach.export check` makes random turns and `npm test` checks that both engines end
them the same way. They agreed on 12,001 random turns, and the 200 in the repo run on every push.

The browser version tries all 242 plays against 881 replies in around a second on my
laptop, because it is faster code and splits the work across threads.

To add a match, export its data with `coach/export.py` and describe it in `web/src/match.ts`.

## Run the Python version

You need Python 3.9 or newer. The solver has nothing to install.

```
python3 -m coach                       # solve the turn I lost
python3 -m unittest discover -s tests  # run the tests
```

To try another turn, copy `coach/match4.py` and change the board.

## How it works

`coach/engine.py` has the rules. It plays a turn from start to finish and follows every random
outcome, so if Gambit could hit five different cards, it plays out all five.

`coach/solver.py` lists the legal plays and runs each one against a list of things the opponent
might do.

`coach/locations.py` has all 195 released locations. 71 of them can still change the last turn,
and the engine has rules for those. Another 99 are over by turn 6. The other 25 raise an error,
mostly because they add random cards or depend on something the solver can't see.

## Guessing the opponent's deck

`predictor/` looks at the cards an opponent has shown and guesses the rest of their deck. It
needs numpy and three files from this [Kaggle dataset](https://www.kaggle.com/datasets/jeanmidev/marvel-snap-decks-and-cards)
by Jean-Michel D.: `cards.csv`, `decks_2025.csv` and `decks_2026.csv`. Put them in `data/kaggle/`.
They aren't in this repo because the dataset doesn't say what its license is.

```
pip install numpy
python3 -m predictor Wong Mystique Morbius
python3 -m predictor.evaluate
```

It assumes the opponent copied a known deck and swapped a few cards. Known decks that explain
the shown cards count for more, and so do recent ones.

I trained it on decks from before September 2026 and tested it on 2,530 decks from September
and October. A simple simulated player played each deck up to turn 5, which shows about 5 cards.
Then each method guessed the other 7.

| Method | Hidden cards guessed |
|---|---|
| Most popular cards | 6.9% |
| [SnapCompanion](https://github.com/dogo/SnapCompanion)'s scoring rule, on archetypes I made with k-means | 41.5% |
| Naive Bayes on card pairs | 45.2% |
| Matching known decks | 50.9% |

It depends a lot on the deck. When a known deck shares 11 of the 12 cards, it guesses 72.7% of
the hidden ones. When no known deck shares more than 7, it guesses 19.6%, and naive Bayes does
better with 22.7%.

People chose to publish these decks, so they aren't a fair sample of who you meet on the ladder.

## Using the guesses in the solver

```
python3 -m coach --predict
python3 -m coach.evaluate
```

`coach/opponent.py` deals 1,000 hands the opponent could have and works out what a decent player
would do with each one. `coach/effects.py` has what their cards do. The solver then looks for the
play that beats the most of them. It takes about 40 seconds in Python.

I tested this on 700 simulated games against decks from September and October, with no location
effects. The solver chose turn 6, and the opponent's real hand decided who won.

| What the solver assumed | Won |
|---|---|
| The opponent does nothing | 71.1% |
| They have any recent deck | 79.4% |
| They have the deck the predictor guessed | 80.1% |
| It knows their exact play | 83.8% |

Planning for a reply helps a lot. Knowing which deck they have added 0.7 points, and that could
still be luck (the 95% range is -0.5 to +1.9).

On the turn I lost, I ran it with 12 different random seeds. For 11 of them it put Blade and
Dracula in the middle and Black Cat on the left, which beats what my opponent really did. The
other time it moved Blade to the right, and that loses. The play I made came between 24th and
38th out of 77. This is one match, and I used it while building the solver, so it doesn't prove
much on its own.

## What's missing

The engine has rules for 80 of the 582 released cards. In simulated games, those are 37% of the
cards opponents play on turn 6, and another 4% have no text. The rest count at printed Power.
The simulated games have the same gap, so expect real results to be worse. Even there it was a
little too sure of itself: it expected to win 82.5% of the games and won 80.1%.

You can only use the 12 cards in my Hela deck, and it only works on turn 6 or later. It doesn't
say when to Snap or retreat.

I also had to guess a few rules that the card text doesn't explain:

- Death still gets her discount in the discard pile.
- Hela brings cards back in order of cost, cheapest first.
- Gambit can target a card that can't be destroyed, and then nothing happens.
- Locations with an end of turn effect go before Black Cat discards herself.
- Warrior Falls needs at least two cards to do anything.
- Two cards with Wong's text make an On Reveal happen three times.
- When Odin repeats a card, Wong repeats that too.
- Mister Fantastic and Klaw add their Power before Iron Man doubles it.
- "The next card you play here" counts separately for each player.

If you know one of these is wrong, please open an issue.

## Card data

I checked the cards and locations against [snap.fan](https://snap.fan) on December 28, 2026.
Balance patches will make some of the numbers wrong.

This is a fan project. It has no connection to Marvel, Second Dinner or Nuverse. It doesn't
touch the game or play for you.
