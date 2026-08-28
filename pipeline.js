/**
 * HireSense panel pipeline utilities.
 *
 * This module contains the pure functions used to:
 *   1. Parse model output.
 *   2. Sanitize values before they reach the DOM.
 *   3. Normalize partially valid model responses.
 *   4. Build prompts for each panel stage.
 *
 * The file is intentionally framework-free so it can run in both the browser
 * and Node/Jest. The browser build also contains an inline copy of these
 * utilities to keep the single-page experience resilient to static hosting.
 */

const CONFIDENCE_LEVELS = ['low', 'medium', 'high'];
const RECOMMENDATIONS = ['Strong Hire', 'Hire', 'Lean Hire', 'No Hire', 'Strong No Hire'];
const MAX_SCORE = 100;

/**
 * Clamp a numeric value to the panel's score range.
 * @param {*} value Value to convert and clamp.
 * @param {number} fallback Value returned when conversion fails.
 * @returns {number}
 */
function clampScore(value, fallback = 0) {
  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return fallback;
  }

  return Math.max(0, Math.min(MAX_SCORE, Math.round(numericValue)));
}

/**
 * Normalize one of the supported confidence levels.
 * @param {*} value Raw confidence value.
 * @param {string} fallback Fallback confidence level.
 * @returns {string}
 */
function normalizeConfidence(value, fallback = 'medium') {
  const normalized = String(value ?? '').trim().toLowerCase();
  return CONFIDENCE_LEVELS.includes(normalized) ? normalized : fallback;
}

/**
 * Extract and parse a JSON object from model output.
 *
 * Models occasionally add markdown fences or a short sentence around JSON.
 * We remove those harmless wrappers while still allowing JSON.parse() to
 * reject genuinely malformed JSON instead of silently accepting bad data.
 *
 * @param {string} text Raw model response.
 * @returns {object} Parsed JSON object.
 * @throws {Error} If the response does not contain a JSON object.
 */
function parseJSON(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Model response must be a string');
  }

  const cleaned = text
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');

  if (start === -1 || end === -1 || end < start) {
    throw new Error('No JSON in model response');
  }

  return JSON.parse(cleaned.slice(start, end + 1));
}

/**
 * Escape text before inserting it into an HTML string.
 * @param {*} value Value to escape.
 * @returns {string} HTML-safe text.
 */
function esc(value) {
  const text = value == null ? '' : String(value);

  return text.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

/**
 * Normalize an individual reviewer response.
 * @param {*} opinion Raw reviewer response.
 * @returns {object} Safe reviewer response.
 */
function normalizeOpinion(opinion) {
  const source = opinion && typeof opinion === 'object' ? opinion : {};

  return {
    score: clampScore(source.score),
    verdict:
      typeof source.verdict === 'string' && source.verdict.trim()
        ? source.verdict.trim()
        : 'No reviewer verdict was returned.',
    quotes: Array.isArray(source.quotes)
      ? source.quotes.filter(item => item && typeof item === 'object')
      : [],
    concerns: Array.isArray(source.concerns) ? source.concerns.filter(Boolean) : [],
    confidence: normalizeConfidence(source.confidence)
  };
}

/**
 * Normalize the deliberation stage response.
 * @param {*} debate Raw deliberation response.
 * @returns {object} Safe deliberation response.
 */
function normalizeDebate(debate) {
  const source = debate && typeof debate === 'object' ? debate : {};

  const turns = Array.isArray(source.turns)
    ? source.turns
        .filter(turn => turn && typeof turn === 'object')
        .map(turn => ({
          persona: typeof turn.persona === 'string' ? turn.persona : 'tech',
          text: typeof turn.text === 'string' ? turn.text : '',
          revised_score:
            turn.revised_score == null ? null : clampScore(turn.revised_score, null)
        }))
    : [];

  return {
    turns,
    unresolved_disagreements: Array.isArray(source.unresolved_disagreements)
      ? source.unresolved_disagreements.filter(Boolean)
      : []
  };
}

/**
 * Normalize the final panel-chair response.
 * @param {*} finalResponse Raw final response.
 * @returns {object} Safe final verdict.
 */
function normalizeFinal(finalResponse) {
  const source = finalResponse && typeof finalResponse === 'object' ? finalResponse : {};
  const recommendation = RECOMMENDATIONS.includes(source.recommendation)
    ? source.recommendation
    : 'Lean Hire';

  return {
    recommendation,
    confidence: normalizeConfidence(source.confidence),
    final_score: clampScore(source.final_score, 50),
    reasoning:
      typeof source.reasoning === 'string' && source.reasoning.trim()
        ? source.reasoning.trim()
        : 'The panel weighed the available evidence and reviewer perspectives to reach this decision.',
    strengths: Array.isArray(source.strengths) ? source.strengths.filter(Boolean) : [],
    concerns: Array.isArray(source.concerns) ? source.concerns.filter(Boolean) : [],
    unresolved_disagreements: Array.isArray(source.unresolved_disagreements)
      ? source.unresolved_disagreements.filter(Boolean)
      : []
  };
}

/**
 * Build the prompt for stage 1: structured candidate profile extraction.
 * @param {string} resume Candidate resume text.
 * @param {string} transcript Interview transcript text.
 * @returns {string}
 */
function buildProfilePrompt(resume, transcript) {
  return `You are a hiring-data extraction system. Read the resume and interview transcript below and extract a compact structured profile.
Respond with ONLY valid JSON, no markdown fences, no preamble, matching exactly this schema:
{"name":"string","target_role":"string","years_experience":"string","skills":["string ... max 8"],"claims":[{"text":"a specific claim, achievement or statement the candidate made","source":"resume"|"transcript"}]  (max 6)}

RESUME:
"""${resume}"""

TRANSCRIPT:
"""${transcript}"""

Respond with ONLY the JSON object.`;
}

/**
 * Build the prompt for stage 2: an independent reviewer assessment.
 * @param {object} persona Reviewer persona.
 * @param {object} profile Structured candidate profile.
 * @param {string} resume Candidate resume text.
 * @param {string} transcript Interview transcript text.
 * @returns {string}
 */
function buildAgentPrompt(persona, profile, resume, transcript) {
  return `You are the ${persona.name} reviewer on a hiring panel. Act as ${persona.brief}.
You have NOT seen any other reviewer's opinion. Form your own independent judgment using only the evidence below.

CANDIDATE PROFILE:
${JSON.stringify(profile)}

RESUME:
"""${resume}"""

TRANSCRIPT:
"""${transcript}"""

Respond with ONLY valid JSON, no markdown fences, matching exactly:
{"score":<integer 0-100>,"verdict":"<one crisp sentence>","quotes":[{"text":"<a real quote or close paraphrase copied from the resume or transcript above>","note":"<why it matters, under 12 words>"}] (2-3 items),"concerns":["<short concern>"] (0-3 items),"confidence":"low"|"medium"|"high"}`;
}

/**
 * Build the prompt for stage 3: direct reviewer-to-reviewer deliberation.
 * @param {object} profile Structured candidate profile.
 * @param {object} opinions Independent reviewer opinions.
 * @returns {string}
 */
function buildDebatePrompt(profile, opinions) {
  return `Four independent hiring reviewers each gave an opinion on a candidate WITHOUT seeing each other's opinions. Now run a short deliberation between them.

CANDIDATE PROFILE:
${JSON.stringify(profile)}

INDEPENDENT OPINIONS:
Technical: ${JSON.stringify(opinions.tech)}
HR & Culture: ${JSON.stringify(opinions.hr)}
Hiring Manager: ${JSON.stringify(opinions.hm)}
Skeptic: ${JSON.stringify(opinions.sk)}

Write a realistic deliberation of 5-7 turns where reviewers respond DIRECTLY to each other by name. At least one reviewer must explicitly agree, disagree, or revise their score BECAUSE of what another said. Do not just restate opinions side by side.

Respond with ONLY valid JSON, no markdown fences:
{"turns":[{"persona":"tech"|"hr"|"hm"|"sk","text":"<1-2 sentences, may name another persona>","revised_score":<integer or null>}] (5-7 items),"unresolved_disagreements":["<short description>"] (0-3 items)}`;
}

/**
 * Build the prompt for stage 4: final panel-chair synthesis.
 * @param {object} profile Structured candidate profile.
 * @param {object} opinions Independent reviewer opinions.
 * @param {object} debate Deliberation response.
 * @returns {string}
 */
function buildFinalPrompt(profile, opinions, debate) {
  return `You are the panel chair reaching a FINAL hiring decision. Do NOT simply average the four scores. Weigh each reviewer's evidence, confidence, and whether their position moved during deliberation, then reason to a decision.

CANDIDATE PROFILE:
${JSON.stringify(profile)}

INDEPENDENT OPINIONS:
${JSON.stringify(opinions)}

DELIBERATION:
${JSON.stringify(debate)}

Respond with ONLY valid JSON, no markdown fences:
{"recommendation":"Strong Hire"|"Hire"|"Lean Hire"|"No Hire"|"Strong No Hire","confidence":"low"|"medium"|"high","final_score":<integer 0-100, your reasoned synthesis, NOT an average>,"reasoning":"<2-3 sentences on HOW you weighed the evidence>","strengths":["<short>"] (2-4 items),"concerns":["<short>"] (1-3 items),"unresolved_disagreements":["<short>"] (0-3 items, drawn from the deliberation)}`;
}

const api = {
  clampScore,
  normalizeConfidence,
  parseJSON,
  esc,
  normalizeOpinion,
  normalizeDebate,
  normalizeFinal,
  buildProfilePrompt,
  buildAgentPrompt,
  buildDebatePrompt,
  buildFinalPrompt
};

// CommonJS export keeps the pure utilities directly testable with Jest.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}

// Browser export makes the same utilities available to the inline app code.
if (typeof window !== 'undefined') {
  Object.assign(window, api);
}
