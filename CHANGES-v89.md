# v89: flicker fix and alert conflict

- public/mx2.js: My Analysis redraws merged into one per frame; scroll position kept. Exit-breach alerts that
  conflict with a HOLD rule now say so in the text.
- public/myx.js: the minute price refresh redraws My Analysis only when prices changed.

Open decision (not changed here): what the portfolio rule should do when the price is below the exit level.
