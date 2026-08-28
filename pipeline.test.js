const {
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
} = require('./pipeline.js');

describe('clampScore', () => {
  test('clamps values into the 0-100 range', () => {
    expect(clampScore(140)).toBe(100);
    expect(clampScore(-4)).toBe(0);
    expect(clampScore(82.4)).toBe(82);
  });

  test('returns the fallback for non-numeric input', () => {
    expect(clampScore('not a score')).toBe(0);
    expect(clampScore('not a score', 50)).toBe(50);
  });
});

describe('normalizeConfidence', () => {
  test('normalizes supported confidence values case-insensitively', () => {
    expect(normalizeConfidence('HIGH')).toBe('high');
    expect(normalizeConfidence(' Medium ')).toBe('medium');
  });

  test('uses medium when the value is unknown', () => {
    expect(normalizeConfidence('unknown')).toBe('medium');
  });
});

describe('parseJSON', () => {
  test('parses a clean JSON object', () => {
    expect(parseJSON('{"a":1,"b":"two"}')).toEqual({ a: 1, b: 'two' });
  });

  test('strips markdown code fences before parsing', () => {
    const text = '```json\n{"score":86,"verdict":"Strong evidence"}\n```';
    expect(parseJSON(text)).toEqual({ score: 86, verdict: 'Strong evidence' });
  });

  test('ignores preamble text before the JSON object', () => {
    expect(parseJSON('Here is the result:\n{"ok":true}')).toEqual({ ok: true });
  });

  test('ignores trailing text after the JSON object', () => {
    expect(parseJSON('{"ok":true}\nLet me know if you need anything else.')).toEqual({ ok: true });
  });

  test('rejects non-string responses clearly', () => {
    expect(() => parseJSON(null)).toThrow('Model response must be a string');
  });

  test('throws a clear error when no JSON object is present', () => {
    expect(() => parseJSON('no json here at all')).toThrow('No JSON in model response');
  });

  test('throws on malformed JSON rather than silently failing', () => {
    expect(() => parseJSON('{"a": 1,}')).toThrow();
  });
});

describe('esc', () => {
  test('escapes HTML special characters', () => {
    expect(esc('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
    );
  });

  test('escapes ampersands and single quotes', () => {
    expect(esc("Tom & Jerry's")).toBe('Tom &amp; Jerry&#39;s');
  });

  test('handles null/undefined input safely', () => {
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
  });

  test('converts non-string values safely', () => {
    expect(esc(123)).toBe('123');
  });

  test('leaves plain text unchanged', () => {
    expect(esc('Senior Backend Engineer')).toBe('Senior Backend Engineer');
  });
});

describe('normalizeOpinion', () => {
  test('fills safe defaults for a partial model response', () => {
    expect(normalizeOpinion({ score: 82, verdict: 'Good fit' })).toEqual({
      score: 82,
      verdict: 'Good fit',
      quotes: [],
      concerns: [],
      confidence: 'medium'
    });
  });

  test('clamps invalid scores and normalizes confidence', () => {
    expect(normalizeOpinion({ score: 140, confidence: 'HIGH' }).score).toBe(100);
    expect(normalizeOpinion({ score: -4, confidence: 'unknown' }).confidence).toBe('medium');
  });
});

describe('normalizeDebate', () => {
  test('normalizes missing debate data to safe arrays', () => {
    expect(normalizeDebate(null)).toEqual({
      turns: [],
      unresolved_disagreements: []
    });
  });

  test('normalizes revised scores while preserving null', () => {
    const result = normalizeDebate({
      turns: [
        { persona: 'tech', text: 'I agree.', revised_score: 104 },
        { persona: 'sk', text: 'Still uncertain.', revised_score: null }
      ]
    });

    expect(result.turns).toEqual([
      { persona: 'tech', text: 'I agree.', revised_score: 100 },
      { persona: 'sk', text: 'Still uncertain.', revised_score: null }
    ]);
  });
});

describe('normalizeFinal', () => {
  test('falls back to a safe recommendation and score', () => {
    expect(normalizeFinal({ recommendation: 'Something Else' })).toMatchObject({
      recommendation: 'Lean Hire',
      confidence: 'medium',
      final_score: 50
    });
  });
});

describe('buildProfilePrompt', () => {
  test('embeds the resume and transcript verbatim', () => {
    const prompt = buildProfilePrompt('RESUME TEXT', 'TRANSCRIPT TEXT');
    expect(prompt).toContain('RESUME TEXT');
    expect(prompt).toContain('TRANSCRIPT TEXT');
  });

  test('instructs the model to respond with JSON only', () => {
    expect(buildProfilePrompt('r', 't')).toMatch(/ONLY valid JSON/);
  });
});

describe('buildAgentPrompt', () => {
  const persona = { name: 'Skeptic', brief: 'a skeptical fact-checker' };
  const profile = { name: 'Jane Doe' };

  test('includes the persona name and brief', () => {
    const prompt = buildAgentPrompt(persona, profile, 'resume', 'transcript');
    expect(prompt).toContain('Skeptic');
    expect(prompt).toContain('a skeptical fact-checker');
  });

  test('explicitly states the reviewer has not seen other opinions', () => {
    const prompt = buildAgentPrompt(persona, profile, 'resume', 'transcript');
    expect(prompt).toMatch(/NOT seen any other reviewer/);
  });

  test('serializes the profile into the prompt', () => {
    const prompt = buildAgentPrompt(persona, profile, 'resume', 'transcript');
    expect(prompt).toContain(JSON.stringify(profile));
  });
});

describe('buildDebatePrompt', () => {
  const profile = { name: 'Jane Doe' };
  const opinions = {
    tech: { score: 80 },
    hr: { score: 70 },
    hm: { score: 75 },
    sk: { score: 60 }
  };

  test('includes all four reviewer opinions', () => {
    const prompt = buildDebatePrompt(profile, opinions);
    expect(prompt).toContain(JSON.stringify(opinions.tech));
    expect(prompt).toContain(JSON.stringify(opinions.hr));
    expect(prompt).toContain(JSON.stringify(opinions.hm));
    expect(prompt).toContain(JSON.stringify(opinions.sk));
  });

  test('requires reviewers to respond directly to each other', () => {
    expect(buildDebatePrompt(profile, opinions)).toMatch(/respond DIRECTLY to each other by name/);
  });
});

describe('buildFinalPrompt', () => {
  const profile = { name: 'Jane Doe' };
  const opinions = { tech: { score: 80 } };
  const debate = { turns: [] };

  test('explicitly forbids simple averaging', () => {
    expect(buildFinalPrompt(profile, opinions, debate)).toMatch(/Do NOT simply average/);
  });

  test('includes the profile, opinions, and debate content', () => {
    const prompt = buildFinalPrompt(profile, opinions, debate);
    expect(prompt).toContain(JSON.stringify(profile));
    expect(prompt).toContain(JSON.stringify(opinions));
    expect(prompt).toContain(JSON.stringify(debate));
  });
});
