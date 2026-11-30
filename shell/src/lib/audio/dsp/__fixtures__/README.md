# Airwindows golden fixtures

`airwindows_golden.json` (added in `610f321`, W-116) holds 60 reference cases: Density 12, Air2 12, Distortion 18, Galactic 6, IronOxide5 6, CreamCoat 6.

Provenance (audit 2026-11-30):

- The outputs were produced on the cloud VM from the original Airwindows C++ `processDoubleReplacing`, not by the TypeScript ports. Evidence: 9,144 of 15,600 outputs are printed `%.17g`-style (for example `0.89249998092651306`), which differs from JavaScript's shortest round-trip form, and the parameters are float32 values printed `%.9g` (`0.649999976`).
- Not reproducible from this repo: the C++ harness, the Airwindows source revision and the generation script were never committed.
- Galactic, IronOxide5 and CreamCoat have only one parameter set each.

Until the harness is committed (BACKLOG, "Audit fixes: leftovers"), treat these fixtures as a regression lock on the current ports, with a one-time external check behind them.
