import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  EXPECTED_RISK_IDS,
  STRIDE_CATEGORIES,
  calculateRpn,
  calculateWses,
  evaluateRelease,
  fmeaBand,
  renderSummary,
  validateRiskRegister,
  wsesBand,
} from "../scripts/security/risk-register.mjs";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const scriptPath = path.join(rootDir, "scripts/security/risk-register.mjs");
const register = JSON.parse(fs.readFileSync(path.join(rootDir, "security/risk-register.json"), "utf8"));
const now = new Date("2026-11-29T00:00:00Z");

function clone(value) {
  return structuredClone(value);
}

test("WSES uses the canonical weighted formula and bands", () => {
  assert.equal(calculateWses({ impact: 8, exploitability: 9, exposure: 9, control: 1 }), 86.5);
  assert.equal(calculateWses({ impact: 10, exploitability: 10, exposure: 10, control: 0 }), 100);
  assert.equal(calculateWses({ impact: 1, exploitability: 1, exposure: 1, control: 10 }), 8.5);
  assert.equal(wsesBand(80), "Critical");
  assert.equal(wsesBand(60), "High");
  assert.equal(wsesBand(40), "Medium");
  assert.equal(wsesBand(39.9), "Low");
  assert.throws(() => calculateWses({ impact: 0, exploitability: 5, exposure: 5, control: 5 }), RangeError);
  assert.throws(() => calculateWses({ impact: 5, exploitability: 5, exposure: 5, control: 11 }), RangeError);
});

test("FMEA calculates RPN and applies the documented bands", () => {
  assert.equal(calculateRpn({ severity: 10, occurrence: 4, detection: 7 }), 280);
  assert.equal(fmeaBand(300), "Critical");
  assert.equal(fmeaBand(200), "High");
  assert.equal(fmeaBand(100), "Medium");
  assert.equal(fmeaBand(99), "Low");
  assert.throws(() => calculateRpn({ severity: 11, occurrence: 1, detection: 1 }), RangeError);
});

test("current register is valid and covers every methodology", () => {
  const result = validateRiskRegister(register, { rootDir, now });
  assert.deepEqual(result.errors, []);
  assert.ok(result.report);
  assert.deepEqual([...EXPECTED_RISK_IDS].sort(), result.report.risks.map((risk) => risk.id).sort());
  assert.deepEqual([...STRIDE_CATEGORIES].sort(), result.report.methodology_coverage.stride);
  assert.equal(result.report.counts.pasta_stages, 7);
  assert.ok(result.report.counts.assets >= 8);
  assert.ok(result.report.methodology_coverage.octave_priorities >= 5);
  assert.equal(result.report.risks[0].id, "V-07");
  assert.equal(result.report.risks[0].wses, 76);
  assert.equal(result.release.decision, "NO-GO");
  assert.equal(result.release.blocker_count, 12);
  assert.match(renderSummary(result), /Real-secret release: NO-GO/);
});

test("missing local evidence is rejected", () => {
  const changed = clone(register);
  changed.risks[0].evidence[0].path = "security/not-present.md";
  const result = validateRiskRegister(changed, { rootDir, now });
  assert.ok(result.errors.some((error) => error.includes("does not exist")));
});

test("unsafe evidence paths are rejected", () => {
  const changed = clone(register);
  changed.risks[0].evidence[0].path = "../outside.md";
  const result = validateRiskRegister(changed, { rootDir, now });
  assert.ok(result.errors.some((error) => error.includes("safe repository-relative path")));
});

test("unknown references and duplicate IDs are rejected", () => {
  const changed = clone(register);
  changed.risks[0].asset_ids.push("A-999");
  changed.controls[1].id = changed.controls[0].id;
  const result = validateRiskRegister(changed, { rootDir, now });
  assert.ok(result.errors.some((error) => error.includes("unknown ID: A-999")));
  assert.ok(result.errors.some((error) => error.includes("duplicate ID")));
});

test("STRIDE requires all six categories", () => {
  const changed = clone(register);
  changed.stride = changed.stride.filter((threat) => threat.category !== "Repudiation");
  const result = validateRiskRegister(changed, { rootDir, now });
  assert.ok(result.errors.some((error) => error.includes("missing required category Repudiation")));
});

test("overdue reviews, invalid dates and scoring-model drift are rejected", () => {
  const changed = clone(register);
  changed.next_review = "2026-01-01";
  changed.scoring_models.wses.weights.impact = 0.4;
  const result = validateRiskRegister(changed, { rootDir, now });
  assert.ok(result.errors.some((error) => error.includes("next_review is overdue")));
  assert.ok(result.errors.some((error) => error.includes("canonical weights")));

  const invalidDate = clone(register);
  invalidDate.next_review = "2027-02-31";
  const dateResult = validateRiskRegister(invalidDate, { rootDir, now });
  assert.ok(dateResult.errors.some((error) => error.includes("next_review must be an ISO date")));
});

test("release acceptance must be allowed, complete and unexpired", () => {
  const base = {
    id: "RG-X",
    name: "Test gate",
    status: "accepted",
    acceptance_allowed: true,
    acceptance: { approver: "Security Owner", rationale: "Time-bounded test", expires_on: "2027-01-01" },
  };
  assert.equal(evaluateRelease([base], now).decision, "GO");
  assert.equal(evaluateRelease([{ ...base, acceptance_allowed: false }], now).decision, "NO-GO");
  assert.equal(evaluateRelease([{ ...base, acceptance: { ...base.acceptance, expires_on: "2026-11-29" } }], now).decision, "NO-GO");
  assert.equal(evaluateRelease([{ ...base, acceptance: { ...base.acceptance, approver: "" } }], now).decision, "NO-GO");
});

test("release enforcement permits GO only when every gate is satisfied", () => {
  assert.equal(evaluateRelease([], now).decision, "NO-GO");
  assert.equal(evaluateRelease([{ id: "RG-X", name: "Done", status: "passed" }], now).decision, "GO");
  assert.equal(evaluateRelease([{ id: "RG-X", name: "Open", status: "pending" }], now).decision, "NO-GO");
});

test("malformed release gates fail closed", () => {
  const release = evaluateRelease([{ id: "RG-X", name: "Done", status: "passed" }, null], now);
  assert.equal(release.decision, "NO-GO");
  assert.equal(release.blocker_count, 1);
  assert.equal(release.blockers[0].status, "invalid");
  assert.equal(evaluateRelease({}, now).decision, "NO-GO");
});

test("malformed register collections return validation errors without throwing", () => {
  const changed = clone(register);
  delete changed.controls;
  changed.stride[0].risk_ids = {};
  changed.release_gates[0].risk_ids = null;
  changed.octave.assets = null;
  let result;
  assert.doesNotThrow(() => {
    result = validateRiskRegister(changed, { rootDir, now });
  });
  assert.equal(result.report, null);
  assert.ok(result.errors.some((error) => error.includes("controls must be an array")));
  assert.ok(result.errors.some((error) => error.includes("stride[0].risk_ids must be an array")));
  assert.ok(result.errors.some((error) => error.includes("release_gates[0].risk_ids must be an array")));
  assert.ok(result.errors.some((error) => error.includes("octave.assets must be an array")));
});

test("risk acceptance requires an acceptance record", () => {
  const changed = clone(register);
  changed.risks[0].status = "accepted";
  const result = validateRiskRegister(changed, { rootDir, now });
  assert.ok(result.errors.some((error) => error.includes("must contain an acceptance record")));
});

test("CLI separates structural validity from real-secret release approval", () => {
  const check = spawnSync(process.execPath, [scriptPath], { cwd: rootDir, encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /Risk register valid/);

  const release = spawnSync(process.execPath, [scriptPath, "--enforce-release"], { cwd: rootDir, encoding: "utf8" });
  assert.equal(release.status, 2, release.stderr);
  assert.match(release.stdout, /Real-secret release: NO-GO/);
  assert.match(release.stderr, /RG-01/);
});
