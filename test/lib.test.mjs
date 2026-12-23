import test from "node:test";
import assert from "node:assert/strict";
import { detectType, onlyBlega } from "../lib.js";

const porto = (dpd) => [["cutoff_bucket", "branch_name", "loan_id", "dpd_old"], ["2026-12-19", "Blega", 1, dpd]];
test("jenis file", () => {
  assert.equal(detectType(porto(0)), "current");
  assert.equal(detectType(porto(18)), "dpd1_30");
  assert.equal(detectType(porto(45)), "dpd31_60");
  assert.equal(detectType(porto(70)), "dpd61_90");
  assert.equal(detectType(porto(120)), null);
  assert.equal(detectType([["Customer Number", "Nama Mitra", "Tunggakan", "Payment Status"]]), "ops");
  assert.equal(detectType([["loan_id", "status_cair", "plafond"]]), "kpDaily");
});
test("hanya Blega dan cutoff terbaru", () => {
  const r = onlyBlega([["cutoff_bucket", "branch_name"], ["2026-12-19", "Blega"], ["2026-12-12", "Blega"], ["2026-12-19", "Kamal"]]);
  assert.equal(r.rows.length, 1);
  assert.equal(r.dropped, 2);
  assert.equal(onlyBlega([["Branch"], ["918"], ["917"]]).rows.length, 1);
  assert.throws(() => onlyBlega([["Branch"], ["917"]]));
});
