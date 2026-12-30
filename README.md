# Snap Out of It

A solver for the last turn of a Marvel Snap match. You give it the board and your hand. It
tries every legal play and ranks them by win chance.

I was playing with an AI chatbot as my coach. On turn 6 it told me to give up the middle, and I
lost that location 11-4 and the match with it. The same cards played in the middle would have
won it 14-11. That turn is saved in `coach/match4.py`. The solver finds the winning play when
M.O.D.O.K. is on its list of possible replies.

## The website

Play it at https://sanketvagal.github.io/snap-out-of-it/

You can replay the turn I lost, or copy in your own last turn and get a ranked list of plays. Drag
cards to a location, or tap a card and then a location. When you end the lost turn, the cards flip
one at a time. The pictures on the cards are patterns made from their names, not Marvel's art. It
guesses the opponent's hand from the cards they have shown. It all runs in your browser, so your
board never leaves your computer.

You can also keep it open during a match and add cards as they're played. Paste your deck in once,
and each card you draw takes one tap. Cards you play use Energy, and you can take
them back until you press Confirm. After the opponent's first card, it shows the 12 cards they
most likely have as buttons. In 600 simulated games those buttons had 43% of the cards the opponent
played. Adding their cards took about 24 taps and letters a game, down from 42 in the old version.

It's meant for practice and for looking back at matches. The game's terms ban bots and automated
tools, so nothing here reads the game or plays for you. You enter everything yourself.

```
cd web
npm install
npm run dev
npm test
```

It uses TypeScript, Preact and Vite. The rules are written twice, in Python and in TypeScript.
`python3 -m coach.export check` makes random turns, and `npm test` checks that both versions end
them the same way and that the opponent answers the same way. They agreed on 6,003 of each, and
300 of each run on every push.

A normal turn takes about 2 seconds. A hand full of random discards took about 10. In that case it
tries every play on some of the replies first, then checks the best 60 on all of them.

- `web/src/engine/` has the rules, the opponent and the deck predictor. It knows nothing about the page.
- `web/src/solver/` splits the work across threads.
- `web/src/setup.ts` turns the board you typed into a turn. You enter Power as the game shows it.
- `web/src/plan.ts` has the cards you've put down but not confirmed.
- `web/src/live.ts` reads your deck and follows cards as they are drawn, played, moved and destroyed.
- `web/src/reveal.ts` plays out a finished turn, using the steps `web/src/engine/record.ts` keeps.
- `web/src/drag.ts` handles dragging, and `web/src/art.ts` draws the card pictures.
- `web/src/screens/` and `web/src/components/` are the page.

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

`coach/effects.py` has the On Reveal abilities. `coach/triggers.py` has what cards do when they are
destroyed, discarded or moved, after a card is played, and at the end of the turn.

`coach/locations.py` has all 195 released locations. 71 of them can still change the last turn,
and the engine has rules for those. Another 99 are over by turn 6. The other 25 raise an error,
mostly because they add random cards or depend on something the solver can't see.

## Guessing the opponent's deck

`predictor/` looks at the cards an opponent has shown and guesses the rest of their deck. It
needs numpy and three files from this [Kaggle dataset](https://www.kaggle.com/datasets/jeanmidev/marvel-snap-decks-and-cards)
by Jean-Michel D.: `cards.csv`, `decks_2025.csv` and `decks_2026.csv`. Put them in `data/kaggle/`.
The website uses a smaller file with only the decks and how much each one counts.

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
| A neural network | 49.4% |
| Matching known decks | 50.9% |
| Matching known decks and the network together | 52.8% |

It depends a lot on the deck. When a known deck shares 11 of the 12 cards, it guesses 72.7% of
the hidden ones. When no known deck shares more than 7, it guesses 19.6%, and naive Bayes does
better with 22.7%.

The network in `predictor/neural.py` sees part of a deck and learns to fill in the rest. It has one
hidden layer and is written in plain numpy. By itself it loses to matching, which can look up a
near copy of the deck. It does better on unfamiliar decks, with 24.5% when no known deck shares
more than 7 cards. Averaging the two beats matching alone by 1.9 points (95% range 1.4 to 2.4).

After turns 2 and 3 the average guesses no more cards than matching does, so the website and the
solver still use matching. It's also a smaller download, and it gives the solver whole hands to
play against.

People chose to publish these decks, so they aren't a fair sample of who you meet on the ladder.

## Using the guesses in the solver

```
python3 -m coach --predict
python3 -m coach.evaluate
```

`coach/opponent.py` deals 1,000 hands the opponent could have and works out what a decent player
would do with each one. The solver then looks for the play that beats the most of them. It takes
about 45 seconds in Python.

I tested this on 700 simulated games against decks from September and October, with no location
effects. The solver chose turn 6, and the opponent's real hand decided who won.

| What the solver assumed | Won |
|---|---|
| The opponent does nothing | 66.4% |
| They have any recent deck | 74.3% |
| They have the deck the predictor guessed | 75.1% |
| It knows their exact play | 81.0% |

Planning for a reply helps a lot. Knowing which deck they have added 0.9 points, and that could
still be luck (the 95% range is -0.3 to +2.0).

On the turn I lost, I ran it with 12 different random seeds. Every time it put Blade and Dracula in
the middle and Black Cat on the left, which beats what my opponent really did. An earlier version
got 11 of 12. The play I made came between 23rd and 35th out of 77. This is one match, and I used it
while building the solver, so it doesn't prove much on its own.

## What's missing

There are 582 released cards. This is how they split up, and how much of what opponents play on
turn 6 of a simulated game each group makes up:

| Cards | Count | Turn 6 plays |
|---|---|---|
| The engine has rules for them | 246 | 66.5% |
| Their text can't change the last turn, like drawing cards | 54 | 11.7% |
| They need a turn on the board first, to Activate or move | 35 | 2.8% |
| No ability | 7 | 2.6% |
| Not done yet, so only their Power counts | 240 | 16.3% |

Many of the last group add random cards, or need something the solver can't see, like the order of a
deck. The website warns you when a card you entered is in that group. The simulated games have the
same gap, so expect real results to be worse.

The solver only looks at playing cards. It won't move a card or use an Activate that's already on
your board, and the website tells you when you have one.

It only works on turn 6 or later. It doesn't say when to Snap or retreat.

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
- A card added at random to a hand is a 3-Cost with 3 Power.
- Gladiator always destroys the card he pulls out, and that card's own text doesn't happen.
- Odin and Misery can't repeat a card that is already in the middle of its own On Reveal.
- Wilson Fisk and Tarantula need your best card to be stronger than theirs. A tie doesn't count.
- Starbrand and Omega Red add their Power after Iron Man doubles.

If you know one of these is wrong, please open an issue.

## Card data

I checked the cards and locations against [snap.fan](https://snap.fan) on December 28, 2026.
Balance patches will make some of the numbers wrong.

This is a fan project. It has no connection to Marvel, Second Dinner or Nuverse. It doesn't
touch the game or play for you.
