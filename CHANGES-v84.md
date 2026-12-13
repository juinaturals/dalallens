# v84: My Analysis batches 1 to 3

Changed files: public/myx.js (one hook line), public/index.html (one script tag), public/mx2.js (new).

Batch 1: My Analysis is split into Overview, Actions, Risk, Charts and AI. Overview has a Today card (up to three actions, plus what changed since your last visit), a call journal (logged when an action changes, exportable as JSON) and daily history on this device.
Batch 2: tapping a holding opens a side panel (desktop) or bottom sheet (phone) with chart, reason, holding figures, valuation, thesis and notes. Charts pinch-zoom and scroll sideways on phones.
Batch 3: XIRR per holding, thesis and review date, estimated charges before a sale (rates in RATES at the top of mx2.js), and a switch hurdle.

Not included yet: alerts and progress (batch 4), goals (batch 5), call scorecard (batch 6). Cash-flow valuation: no such module was found in v83, so none is shown.
Test: node test of XIRR, journal, changes and charges (passes). Not yet run in a browser or against live NSE data.
Data is stored in each browser's localStorage, so phone and laptop keep separate journals.
