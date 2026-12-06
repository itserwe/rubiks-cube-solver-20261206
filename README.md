# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/itserwe/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/itserwe/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A fast, deterministic 3x3x3 Rubik's Cube solver in plain JavaScript (Node 22, stdlib only, no dependencies). It reads each cube's 54-letter Kociemba facelet string and writes a short move sequence that solves it, in the half-turn metric.

## Algorithm

Herbert Kociemba's two-phase algorithm, implemented from scratch:

- **Phase 1** — IDA* to the subgroup `<U, D, R2, F2, L2, B2>` (all pieces oriented, slice edges in the slice), guided by pruning tables over the twist, flip and slice coordinates.
- **Phase 2** — IDA* inside that subgroup (moves `U, U2, U', R2, F2, D, D2, D', L2, B2`) to the solved cube, guided by pruning tables over the corner/edge permutation and slice coordinates.
- **Extra pruning table** — a joint `(flip, twist)` table, on top of the usual `(slice, flip)` and `(slice, twist)` tables, tightens the phase-1 heuristic and cuts phase-1 search nodes roughly 3x versus the house baseline's tables.
- **Search policy** — a fast first solution (≤21 moves) is secured for every cube, then the remaining node budget (35M nodes per cube) is spent hunting for a shorter one. Every cutoff is by counted nodes, never by the clock, so two runs produce byte-identical output.

## Practice results

Practice set (`rubiks-cube-solver-01-run-20261206`): **score 672,250** (house two-phase baseline: 585,405), solutions of 20, 20, 19, 20, 19, 20, 21, 18, 19, 20 moves, in ~17.5 s for the whole set.
