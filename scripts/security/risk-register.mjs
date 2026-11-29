import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STRIDE_CATEGORIES = Object.freeze([
  "Spoofing",
  "Tampering",
  "Repudiation",
  "Information disclosure",
  "Denial of service",
  "Elevation of privilege",
]);

export const EXPECTED_RISK_IDS = Object.freeze([
  "V-01", "V-02", "V-03", "V-04", "V-05", "V-06", "V-07",
  "V-08", "V-09", "V-10", "V-11", "V-12", "V-13",
]);

export const WSES_FORMULA = "100 * (0.35 * I / 10 + 0.30 * E / 10 + 0.20 * X / 10 + 0.15 * (10 - C) / 10)";
export const WSES_WEIGHTS = Object.freeze({ impact: 0.35, exploitability: 0.30, exposure: 0.20, control_gap: 0.15 });
export const WSES_BANDS = Object.freeze({ Critical: 80, High: 60, Medium: 40, Low: 0 });
export const FMEA_FORMULA = "severity * occurrence * detection";
export const FMEA_BANDS = Object.freeze({ Critical: 300, High: 200, Medium: 100, Low: 0 });

const RISK_STATUSES = new Set(["open", "partial", "implemented", "accepted", "closed"]);
const TREATMENTS = new Set(["mitigate", "avoid", "transfer", "accept"]);
const CONFIDENCE_LEVELS = new Set(["low", "medium", "high"]);
const PASTA_STATUSES = new Set(["not_started", "partial", "complete"]);
const GATE_STATUSES = new Set(["passed", "pending", "failed", "accepted"]);
const EVIDENCE_TYPES = new Set(["code", "test", "document", "operational", "external"]);
const ACTION_PRIORITIES = new Set(["P0", "P1", "P2", "P3"]);
const APPROVAL_STATUSES = new Set(["pending", "approved", "rejected"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isIntegerInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function todayString(now) {
  const value = now instanceof Date ? now : new Date(now ?? Date.now());
  return value.toISOString().slice(0, 10);
}

export function calculateWses(factors) {
  if (!isRecord(factors)) throw new TypeError("WSES factors must be an object");
  const { impact, exploitability, exposure, control } = factors;
  if (!isIntegerInRange(impact, 1, 10)
    || !isIntegerInRange(exploitability, 1, 10)
    || !isIntegerInRange(exposure, 1, 10)
    || !isIntegerInRange(control, 0, 10)) {
    throw new RangeError("WSES requires integer impact/exploitability/exposure 1-10 and control 0-10");
  }
  return (35 * impact + 30 * exploitability + 20 * exposure + 15 * (10 - control)) / 10;
}

export function wsesBand(score) {
  if (!Number.isFinite(score)) throw new TypeError("WSES score must be finite");
  if (score >= WSES_BANDS.Critical) return "Critical";
  if (score >= WSES_BANDS.High) return "High";
  if (score >= WSES_BANDS.Medium) return "Medium";
  return "Low";
}

export function calculateRpn(scores) {
  if (!isRecord(scores)) throw new TypeError("FMEA scores must be an object");
  const { severity, occurrence, detection } = scores;
  if (!isIntegerInRange(severity, 1, 10)
    || !isIntegerInRange(occurrence, 1, 10)
    || !isIntegerInRange(detection, 1, 10)) {
    throw new RangeError("FMEA requires integer severity/occurrence/detection values from 1 to 10");
  }
  return severity * occurrence * detection;
}

export function fmeaBand(score) {
  if (!Number.isInteger(score) || score < 1 || score > 1000) throw new RangeError("RPN must be an integer from 1 to 1000");
  if (score >= FMEA_BANDS.Critical) return "Critical";
  if (score >= FMEA_BANDS.High) return "High";
  if (score >= FMEA_BANDS.Medium) return "Medium";
  return "Low";
}

function validateAcceptance(acceptance, location, errors, today) {
  if (!isRecord(acceptance)) {
    errors.push(`${location} must contain an acceptance record`);
    return;
  }
  if (!isNonEmptyString(acceptance.approver)) errors.push(`${location}.approver is required`);
  if (!isNonEmptyString(acceptance.rationale)) errors.push(`${location}.rationale is required`);
  if (!isValidDate(acceptance.expires_on)) {
    errors.push(`${location}.expires_on must be an ISO date`);
  } else if (acceptance.expires_on <= today) {
    errors.push(`${location}.expires_on must be in the future`);
  }
}

function validateEvidenceList(evidence, location, errors, rootDir) {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    errors.push(`${location} must contain at least one evidence record`);
    return;
  }
  evidence.forEach((item, index) => {
    const itemLocation = `${location}[${index}]`;
    if (!isRecord(item)) {
      errors.push(`${itemLocation} must be an object`);
      return;
    }
    if (!EVIDENCE_TYPES.has(item.type)) errors.push(`${itemLocation}.type is invalid`);
    if (item.type === "external") {
      if (!isNonEmptyString(item.reference)) errors.push(`${itemLocation}.reference is required for external evidence`);
      return;
    }
    if (!isNonEmptyString(item.path)) {
      errors.push(`${itemLocation}.path is required`);
      return;
    }
    if (path.isAbsolute(item.path) || item.path.includes("..") || item.path.includes("\\")) {
      errors.push(`${itemLocation}.path must be a safe repository-relative path`);
      return;
    }
    const absolutePath = path.resolve(rootDir, item.path);
    try {
      if (!fs.statSync(absolutePath).isFile()) errors.push(`${itemLocation}.path is not a file: ${item.path}`);
    } catch {
      errors.push(`${itemLocation}.path does not exist or is inaccessible: ${item.path}`);
    }
  });
}

function validateReferences(value, validIds, location, errors, { required = false } = {}) {
  if (!Array.isArray(value)) {
    errors.push(`${location} must be an array`);
    return;
  }
  if (required && value.length === 0) errors.push(`${location} must not be empty`);
  value.forEach((id, index) => {
    if (!validIds.has(id)) errors.push(`${location}[${index}] references unknown ID: ${id}`);
  });
}

function validateUniqueRecords(records, prefix, location, errors) {
  if (!Array.isArray(records)) {
    errors.push(`${location} must be an array`);
    return new Set();
  }
  const ids = new Set();
  records.forEach((record, index) => {
    if (!isRecord(record)) {
      errors.push(`${location}[${index}] must be an object`);
      return;
    }
    if (!isNonEmptyString(record.id) || !record.id.startsWith(prefix)) {
      errors.push(`${location}[${index}].id must start with ${prefix}`);
      return;
    }
    if (ids.has(record.id)) errors.push(`${location} contains duplicate ID: ${record.id}`);
    ids.add(record.id);
  });
  return ids;
}

function validateWsesFactors(factors, location, errors) {
  if (!isRecord(factors)) {
    errors.push(`${location} must be an object`);
    return;
  }
  for (const key of ["impact", "exploitability", "exposure"]) {
    if (!isIntegerInRange(factors[key], 1, 10)) errors.push(`${location}.${key} must be an integer from 1 to 10`);
  }
  if (!isIntegerInRange(factors.control, 0, 10)) errors.push(`${location}.control must be an integer from 0 to 10`);
}

function validateScoringModels(models, errors) {
  if (!isRecord(models) || !isRecord(models.wses) || !isRecord(models.fmea)) {
    errors.push("scoring_models must define wses and fmea");
    return;
  }
  if (models.wses.formula !== WSES_FORMULA) errors.push("scoring_models.wses.formula does not match the canonical WSES formula");
  if (JSON.stringify(models.wses.weights) !== JSON.stringify(WSES_WEIGHTS)) errors.push("scoring_models.wses.weights do not match the canonical weights");
  if (JSON.stringify(models.wses.bands) !== JSON.stringify(WSES_BANDS)) errors.push("scoring_models.wses.bands do not match the canonical bands");
  if (models.fmea.formula !== FMEA_FORMULA) errors.push("scoring_models.fmea.formula does not match the canonical RPN formula");
  if (JSON.stringify(models.fmea.bands) !== JSON.stringify(FMEA_BANDS)) errors.push("scoring_models.fmea.bands do not match the canonical bands");
}

function gateIsSatisfied(gate, today) {
  if (gate.status === "passed") return true;
  if (gate.status !== "accepted" || gate.acceptance_allowed !== true) return false;
  return isRecord(gate.acceptance)
    && isNonEmptyString(gate.acceptance.approver)
    && isNonEmptyString(gate.acceptance.rationale)
    && isValidDate(gate.acceptance.expires_on)
    && gate.acceptance.expires_on > today;
}

export function evaluateRelease(gates, now = new Date()) {
  const today = todayString(now);
  const records = Array.isArray(gates) ? gates : [];
  const blockers = records.map((gate, index) => {
    if (!isRecord(gate)) {
      return { id: "unknown", name: `Invalid release gate at index ${index}`, status: "invalid", owner: "unassigned" };
    }
    if (gateIsSatisfied(gate, today)) return null;
    return {
      id: gate.id ?? "unknown",
      name: gate.name ?? "Unnamed release gate",
      status: gate.status ?? "invalid",
      owner: gate.owner ?? "unassigned",
    };
  }).filter((gate) => gate !== null);
  return {
    decision: blockers.length === 0 && records.length > 0 ? "GO" : "NO-GO",
    blocker_count: blockers.length,
    blockers,
  };
}

export function validateRiskRegister(register, options = {}) {
  const errors = [];
  const warnings = [];
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const today = todayString(options.now);

  if (!isRecord(register)) return { errors: ["Risk register must be a JSON object"], warnings, report: null, release: evaluateRelease([], today) };

  if (register.schema_version !== "1.0") errors.push("schema_version must be 1.0");
  for (const field of ["register_id", "title", "prepared_by"]) {
    if (!isNonEmptyString(register[field])) errors.push(`${field} must be a non-empty string`);
  }
  if (!Array.isArray(register.scope) || register.scope.length === 0 || register.scope.some((item) => !isNonEmptyString(item))) {
    errors.push("scope must be a non-empty array of strings");
  }
  if (!isValidDate(register.effective_date)) {
    errors.push("effective_date must be an ISO date");
  }
  if (!isValidDate(register.next_review)) {
    errors.push("next_review must be an ISO date");
  } else if (register.next_review < today) {
    errors.push("next_review is overdue");
  }
  if (isValidDate(register.effective_date) && isValidDate(register.next_review) && register.next_review <= register.effective_date) {
    errors.push("next_review must be after effective_date");
  }
  if (!APPROVAL_STATUSES.has(register.approval_status)) errors.push("approval_status is invalid");
  if (register.approval_status === "approved") {
    if (!isNonEmptyString(register.approved_by)) errors.push("approved_by is required when approval_status is approved");
    if (!isValidDate(register.approved_on)) errors.push("approved_on must be an ISO date when approval_status is approved");
  }
  validateScoringModels(register.scoring_models, errors);

  const assetIds = validateUniqueRecords(register.octave?.assets, "A-", "octave.assets", errors);
  const controlIds = validateUniqueRecords(register.controls, "C-", "controls", errors);
  const riskIds = validateUniqueRecords(register.risks, "V-", "risks", errors);
  const threatIds = validateUniqueRecords(register.stride, "T-", "stride", errors);
  validateUniqueRecords(register.release_gates, "RG-", "release_gates", errors);

  const expectedRisks = new Set(EXPECTED_RISK_IDS);
  for (const id of EXPECTED_RISK_IDS) {
    if (!riskIds.has(id)) errors.push(`risks is missing required finding ${id}`);
  }
  for (const id of riskIds) {
    if (!expectedRisks.has(id)) warnings.push(`risk ${id} is outside the current V-01 through V-13 register`);
  }

  if (!Array.isArray(register.pasta)) {
    errors.push("pasta must be an array");
  } else {
    const expectedStages = new Set(["PASTA-1", "PASTA-2", "PASTA-3", "PASTA-4", "PASTA-5", "PASTA-6", "PASTA-7"]);
    const seenStages = new Set();
    register.pasta.forEach((stage, index) => {
      const location = `pasta[${index}]`;
      if (!isRecord(stage)) {
        errors.push(`${location} must be an object`);
        return;
      }
      if (!expectedStages.has(stage.id)) errors.push(`${location}.id is invalid`);
      if (seenStages.has(stage.id)) errors.push(`pasta contains duplicate stage ${stage.id}`);
      seenStages.add(stage.id);
      if (!isNonEmptyString(stage.name)) errors.push(`${location}.name is required`);
      if (!PASTA_STATUSES.has(stage.status)) errors.push(`${location}.status is invalid`);
      for (const field of ["inputs", "outputs"]) {
        if (!Array.isArray(stage[field]) || stage[field].length === 0 || stage[field].some((item) => !isNonEmptyString(item))) {
          errors.push(`${location}.${field} must be a non-empty array of strings`);
        }
      }
      if (!Array.isArray(stage.open_items) || stage.open_items.some((item) => !isNonEmptyString(item))) errors.push(`${location}.open_items must be an array of strings`);
      validateEvidenceList(stage.evidence, `${location}.evidence`, errors, rootDir);
    });
    for (const id of expectedStages) {
      if (!seenStages.has(id)) errors.push(`pasta is missing required stage ${id}`);
    }
  }

  if (!isRecord(register.octave)) {
    errors.push("octave must be an object");
  } else {
    if (Array.isArray(register.octave.assets)) register.octave.assets.forEach((asset, index) => {
      const location = `octave.assets[${index}]`;
      if (!isRecord(asset)) return;
      for (const field of ["name", "sensitivity", "impact", "owner"]) {
        if (!isNonEmptyString(asset[field])) errors.push(`${location}.${field} is required`);
      }
    });
    if (!Array.isArray(register.octave.priorities) || register.octave.priorities.length === 0) {
      errors.push("octave.priorities must be a non-empty array");
    } else {
      const priorityIds = new Set();
      register.octave.priorities.forEach((priority, index) => {
        const location = `octave.priorities[${index}]`;
        if (!isRecord(priority)) {
          errors.push(`${location} must be an object`);
          return;
        }
        if (!isNonEmptyString(priority.id) || !priority.id.startsWith("OCTAVE-")) errors.push(`${location}.id must start with OCTAVE-`);
        if (priorityIds.has(priority.id)) errors.push(`octave.priorities contains duplicate ID ${priority.id}`);
        priorityIds.add(priority.id);
        for (const field of ["priority", "owner"]) {
          if (!isNonEmptyString(priority[field])) errors.push(`${location}.${field} is required`);
        }
        if (!isValidDate(priority.target_date)) errors.push(`${location}.target_date must be an ISO date`);
        validateReferences(priority.risk_ids, riskIds, `${location}.risk_ids`, errors, { required: true });
      });
    }
  }

  if (Array.isArray(register.controls)) register.controls.forEach((control, index) => {
    if (!isRecord(control)) return;
    const location = `controls[${index}]`;
    if (!isNonEmptyString(control.name)) errors.push(`${location}.name is required`);
    if (!["local_verified", "operational_pending", "partial", "not_implemented"].includes(control.verification_status)) errors.push(`${location}.verification_status is invalid`);
    validateEvidenceList(control.evidence, `${location}.evidence`, errors, rootDir);
  });

  const coveredStride = new Set();
  const coveredRisks = new Set();
  if (Array.isArray(register.stride)) register.stride.forEach((threat, index) => {
    if (!isRecord(threat)) return;
    const location = `stride[${index}]`;
    if (!STRIDE_CATEGORIES.includes(threat.category)) errors.push(`${location}.category is invalid`);
    coveredStride.add(threat.category);
    for (const field of ["element", "boundary", "scenario", "verification"]) {
      if (!isNonEmptyString(threat[field])) errors.push(`${location}.${field} is required`);
    }
    validateReferences(threat.risk_ids, riskIds, `${location}.risk_ids`, errors, { required: true });
    validateReferences(threat.control_ids, controlIds, `${location}.control_ids`, errors, { required: true });
    if (Array.isArray(threat.risk_ids)) threat.risk_ids.forEach((id) => coveredRisks.add(id));
  });
  for (const category of STRIDE_CATEGORIES) {
    if (!coveredStride.has(category)) errors.push(`stride is missing required category ${category}`);
  }

  if (Array.isArray(register.risks)) register.risks.forEach((risk, index) => {
    if (!isRecord(risk)) return;
    const location = `risks[${index}]`;
    for (const field of ["title", "description", "owner", "residual_risk", "next_action"]) {
      if (!isNonEmptyString(risk[field])) errors.push(`${location}.${field} is required`);
    }
    if (!RISK_STATUSES.has(risk.status)) errors.push(`${location}.status is invalid`);
    if (!TREATMENTS.has(risk.treatment)) errors.push(`${location}.treatment is invalid`);
    if (!CONFIDENCE_LEVELS.has(risk.confidence)) errors.push(`${location}.confidence is invalid`);
    if (!isValidDate(risk.due_date)) errors.push(`${location}.due_date must be an ISO date`);
    if (isValidDate(register.effective_date) && isValidDate(risk.due_date) && risk.due_date < register.effective_date) errors.push(`${location}.due_date must not precede effective_date`);
    validateReferences(risk.asset_ids, assetIds, `${location}.asset_ids`, errors, { required: true });
    validateReferences(risk.threat_ids, threatIds, `${location}.threat_ids`, errors, { required: true });
    validateReferences(risk.control_ids, controlIds, `${location}.control_ids`, errors, { required: true });
    validateEvidenceList(risk.evidence, `${location}.evidence`, errors, rootDir);
    validateWsesFactors(risk.inherent_wses, `${location}.inherent_wses`, errors);
    validateWsesFactors(risk.wses, `${location}.wses`, errors);
    if (!isRecord(risk.fmea)) {
      errors.push(`${location}.fmea must be an object`);
    } else {
      for (const field of ["failure_mode", "effect", "cause", "recommended_action"]) {
        if (!isNonEmptyString(risk.fmea[field])) errors.push(`${location}.fmea.${field} is required`);
      }
      for (const field of ["severity", "occurrence", "detection"]) {
        if (!isIntegerInRange(risk.fmea[field], 1, 10)) errors.push(`${location}.fmea.${field} must be an integer from 1 to 10`);
      }
      if (!ACTION_PRIORITIES.has(risk.fmea.action_priority)) errors.push(`${location}.fmea.action_priority is invalid`);
    }
    if (risk.status === "accepted") validateAcceptance(risk.acceptance, `${location}.acceptance`, errors, today);
  });

  const gatedRisks = new Set();
  if (Array.isArray(register.release_gates)) register.release_gates.forEach((gate, index) => {
    if (!isRecord(gate)) return;
    const location = `release_gates[${index}]`;
    for (const field of ["name", "owner", "requirement"]) {
      if (!isNonEmptyString(gate[field])) errors.push(`${location}.${field} is required`);
    }
    if (!GATE_STATUSES.has(gate.status)) errors.push(`${location}.status is invalid`);
    if (typeof gate.acceptance_allowed !== "boolean") errors.push(`${location}.acceptance_allowed must be boolean`);
    validateReferences(gate.risk_ids, riskIds, `${location}.risk_ids`, errors, { required: true });
    validateEvidenceList(gate.evidence, `${location}.evidence`, errors, rootDir);
    if (Array.isArray(gate.risk_ids)) gate.risk_ids.forEach((id) => gatedRisks.add(id));
    if (gate.status === "accepted") {
      if (gate.acceptance_allowed !== true) errors.push(`${location} cannot be accepted because acceptance_allowed is false`);
      validateAcceptance(gate.acceptance, `${location}.acceptance`, errors, today);
    }
  });
  for (const id of EXPECTED_RISK_IDS) {
    if (!coveredRisks.has(id)) errors.push(`risk ${id} is not linked to a STRIDE threat`);
    if (!gatedRisks.has(id)) errors.push(`risk ${id} is not covered by a release gate`);
  }

  const release = evaluateRelease(register.release_gates, today);
  if (errors.length > 0) return { errors, warnings, report: null, release };

  const riskRows = register.risks.map((risk) => {
    const currentWses = calculateWses(risk.wses);
    const inherentWses = calculateWses(risk.inherent_wses);
    const rpn = calculateRpn(risk.fmea);
    return {
      id: risk.id,
      title: risk.title,
      status: risk.status,
      owner: risk.owner,
      due_date: risk.due_date,
      confidence: risk.confidence,
      wses: Number(currentWses.toFixed(1)),
      wses_band: wsesBand(currentWses),
      inherent_wses: Number(inherentWses.toFixed(1)),
      rpn,
      rpn_band: fmeaBand(rpn),
      action_priority: risk.fmea.action_priority,
    };
  }).sort((a, b) => b.wses - a.wses || a.id.localeCompare(b.id));

  const report = {
    register_id: register.register_id,
    effective_date: register.effective_date,
    next_review: register.next_review,
    approval_status: register.approval_status,
    counts: {
      risks: register.risks.length,
      threats: register.stride.length,
      controls: register.controls.length,
      assets: register.octave.assets.length,
      pasta_stages: register.pasta.length,
      release_gates: register.release_gates.length,
    },
    methodology_coverage: {
      stride: [...coveredStride].sort(),
      pasta_stage_status: Object.fromEntries(register.pasta.map((stage) => [stage.id, stage.status])),
      octave_assets: register.octave.assets.length,
      octave_priorities: register.octave.priorities.length,
    },
    risks: riskRows,
    release,
  };

  return { errors, warnings, report, release };
}

export function loadRiskRegister(registerPath) {
  return JSON.parse(fs.readFileSync(registerPath, "utf8"));
}

export function renderSummary(result) {
  if (!result.report) return `Risk register invalid: ${result.errors.length} error(s).`;
  const highest = result.report.risks[0];
  return [
    `Risk register valid: ${result.report.counts.risks} risks, ${result.report.counts.threats} threats, ${result.report.counts.controls} controls.`,
    `Highest current WSES: ${highest.id} ${highest.wses.toFixed(1)} (${highest.wses_band}).`,
    `Real-secret release: ${result.release.decision} (${result.release.blocker_count} blocking gate(s) unresolved).`,
  ].join("\n");
}

function parseArgs(argv) {
  const options = { check: true, enforceRelease: false, output: null, register: null, rootDir: process.cwd() };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--enforce-release") {
      options.enforceRelease = true;
    } else if (arg === "--output" || arg === "--register" || arg === "--root") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`Missing value for ${arg}`);
      index += 1;
      if (arg === "--output") options.output = value;
      else if (arg === "--register") options.register = value;
      else options.rootDir = value;
    } else if (arg === "--help") {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log("Usage: node scripts/security/risk-register.mjs [--enforce-release] [--output FILE] [--register FILE] [--root DIR]");
      return;
    }
    const rootDir = path.resolve(options.rootDir);
    const registerPath = path.resolve(rootDir, options.register ?? "security/risk-register.json");
    const register = loadRiskRegister(registerPath);
    const result = validateRiskRegister(register, { rootDir });
    if (result.errors.length > 0) {
      console.error(renderSummary(result));
      result.errors.forEach((error) => console.error(`- ${error}`));
      process.exitCode = 1;
      return;
    }
    result.warnings.forEach((warning) => console.error(`Warning: ${warning}`));
    if (options.output) {
      const outputPath = path.resolve(rootDir, options.output);
      fs.writeFileSync(outputPath, `${JSON.stringify(result.report, null, 2)}\n`, "utf8");
    }
    console.log(renderSummary(result));
    if (options.enforceRelease && result.release.decision !== "GO") {
      result.release.blockers.forEach((gate) => console.error(`- ${gate.id}: ${gate.name} (${gate.status}; owner ${gate.owner})`));
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
