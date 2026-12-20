// Offline checks: the trading cost and tax model behaves as described.
import { roundTripCostPct, slippagePerSide, afterCostAndTax, describeModel, COST_MODEL } from "../public/cost-core.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
ok(slippagePerSide(100) === 0.05 && slippagePerSide(20) === 0.15 && slippagePerSide(2) === 0.40 && slippagePerSide(0.5) === 1.0, "liquid stocks pay less slippage than illiquid ones");
ok(Math.abs(roundTripCostPct(100) - 0.20) < 1e-9, "the most liquid stock: 0.10% fixed plus 2 × 0.05%");
ok(roundTripCostPct(0.5) > roundTripCostPct(100) * 5, "an illiquid stock costs several times more to trade");
ok(slippagePerSide(NaN) === 1.0 && slippagePerSide(-5) === 1.0, "missing or negative turnover uses the most expensive band");
ok(afterCostAndTax(5, 100) > 0 && afterCostAndTax(5, 100) < 5, "a gain is reduced by costs and tax");
ok(afterCostAndTax(-2, 100) < -2, "a loss is made worse by costs (no tax credit)");
ok(Math.abs(afterCostAndTax(1, 0.5) + 0.0) < 1e9 && afterCostAndTax(1, 0.5) < 0, "a small gain can become a loss after costs on an illiquid stock");
ok(describeModel().includes("Not a broker quote") && COST_MODEL.shortTermTaxPct === 20, "the model says it is an assumption and states the tax rate");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
