/** Limits on what one workflow can define and use. Documented in WORKFLOW_DEFINITION.md. */
export const LIMITS = Object.freeze({
  steps: 50,
  /** Conditions inside conditions. */
  branchDepth: 5,
  definitionDepth: 40,
  /** Nesting of trigger data and step output. */
  dataDepth: 32,
  inputBytes: 256 * 1024,
  /** Also applies to one step's resolved settings, so references cannot multiply data. */
  outputBytes: 256 * 1024,
  /** Trigger data and all outputs of one execution together. */
  totalBytes: 1024 * 1024,
  defaultDurationSeconds: 3600,
  maxDurationSeconds: 30 * 24 * 3600,
});
