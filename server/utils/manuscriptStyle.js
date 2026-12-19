/**
 * Style checks for one manuscript section, run when a section is saved (manuscript.js) so the agent fixes the
 * text before the author reads it. The rules are the lab's house style (skills/hydro-paper-writing,
 * references/writing-rules.md, ported from PaperTemplates' check_manuscript.py) plus HydroClaw's own: science
 * sections never describe software, numbers carry the precision the data support, and no section repeats
 * another.
 *
 * Each issue is { rule, excerpt, fix }. Rules:
 *   A  abstract longer than 150 words
 *   B  pointer to a section ("Section 3.2", "see below", "in this section")
 *   C  bold run-in label, or a colon that sets up emphasis in running prose
 *   D  verdict then justification ("This is because…", "The reason is…")
 *   E  sentence under 15 words, one-sentence paragraph, or a short paragraph opener
 *   F  list or inline (i)/(ii) enumeration in the narrative
 *   W  word or phrase the house style avoids
 *   S  software, code, scripts or files described in a science section
 *   N  number with more significant digits than the data support, unit written as m3/s, range with a hyphen
 *   R  sentence that repeats another section (five-word runs at least half shared)
 *   P  paragraph that opens on a figure or table ("Figure 3 shows…") instead of the finding
 */

const SHORT_WORDS = 15;

// Words and phrases to leave out (house list plus generated-text idioms). Statistical "robust" and
// "significant" with a test are allowed; the patterns below exclude the common legitimate forms.
const AVOID = [
  ['in order to', 'write "to"'],
  ['utiliz\\w*', 'use "use"'],
  ['leverag\\w*', 'name the actual verb'],
  ['novel', 'say what is new and measure it'],
  ['seamless\\w*', 'state the property and its evidence'],
  ['cutting-edge', 'delete'],
  ['state-of-the-art', 'name the method and its reference'],
  ['pave[sd]? the way', 'name the next concrete step'],
  ['plethora', 'give the number'],
  ['myriad', 'give the number'],
  ['it is (?:worth noting|important to note|worth mentioning)', 'delete; state the point'],
  ['it should be noted', 'delete; state the point'],
  ['plays? an? (?:crucial|pivotal|key|important|vital) role', 'name the effect'],
  ['delv\\w*', 'delete'],
  ['underscor\\w*', 'state the finding'],
  ['shed(?:s|ding)? light on', 'state what was found'],
  ['in the realm of', 'delete'],
  ['a testament to', 'delete'],
  ['tapestry', 'delete'],
  ['multifaceted', 'name the facets'],
  ['holistic', 'state the property and its evidence'],
  ['synerg\\w*', 'state the effect and its evidence'],
  ['unprecedented', 'give the comparison with numbers'],
  ['game[- ]chang\\w*', 'delete'],
  ['immense', 'give the number'],
  ['crucial', 'name the consequence'],
  ['pivotal', 'name the consequence'],
  ['paramount', 'name the consequence'],
  ['comprehensive', 'say what is covered'],
  ['very', 'give the number or delete'],
  ['clearly', 'delete'],
  ['obviously', 'delete'],
  ['interestingly', 'delete'],
  ['importantly', 'delete'],
  ['notably', 'delete'],
  ['moreover', 'delete; the order of the sentences carries the logic'],
  ['furthermore', 'delete; the order of the sentences carries the logic'],
  ['additionally', 'delete; the order of the sentences carries the logic'],
  ['in conclusion', 'delete'],
  ['in summary', 'delete'],
  ['to summarize', 'delete'],
  ['overall,', 'delete'],
  ['robust(?:ly|ness)?(?! (?:regression|estimat|standard error|statistic))', 'state the property and its evidence (robust only in its statistical sense)'],
  ['(?:highlights?|highlighted)(?= (?:the|that|how|a|an))', 'state the finding'],
];
const AVOID_RE = AVOID.map(([p, fix]) => [new RegExp(`\\b${p}\\b`, 'gi'), fix]);

const JUSTIFY = [
  /\bThis (?:is|was) (?:the expected|because|why|good|important|consistent with expectations)\b/,
  /\bThis (?:matters|works|helps|is important) because\b/,
  /\bThe reason (?:is|was|for this)\b/,
  /\bHere(?:'s| is) why\b/,
  /\bwhich is what\b/,
  /\bThis (?:simplification|choice|approach|design|assumption) (?:is|was) (?:sufficient|adequate|appropriate|justified|reasonable)\b/,
  /\bThat is why\b/,
];

// Software in a science section: code spans, package::function or package.function(), runtimes, HydroClaw's
// own plumbing. Methods names a package once, with its version and citation, where the method is described.
const SOFTWARE = [
  [/`[^`]+`/g, 'code or a package in backticks; name the method, and cite the package once in Methods'],
  [/\b[a-zA-Z][\w.]*::[\w.]+/g, 'an R function call; name the method instead'],
  [/\b(?:pandas|numpy|scipy|xarray|geopandas|rasterio|matplotlib)\.[\w.]+(?:\(\))?/g, 'a Python function; name the method instead'],
  [/\bHydroClaw\b|\.hydroclaw\b|\brun records?\b|\bstep ids?\b|\bscripts?\b(?! (?:were|was) archived)|\bpipelines?\b|\bthe agent\b/gi, 'HydroClaw, scripts or records in a science section; provenance belongs in the availability statements'],
  [/\b[\w-]+\/[\w./-]+\.(?:csv|json|nc|tif|parquet|py|R|png)\b/g, 'a file path'],
];

const UNITS = [
  [/\b(?:m3\/s|m\^3\/s|ft3\/s|ft\^3\/s|cms)\b/g, 'write m³ s⁻¹ or ft³ s⁻¹ (m^3^ s^−1^)'],
  [/\bcfs\b/g, 'write ft³ s⁻¹ (ft^3^ s^−1^) in the text'],
  [/\bkm2\b|\bmi2\b/g, 'write km² or mi² (km^2^)'],
];

const DOT = '․'; // stand-in for an abbreviation's period, so it does not end a sentence
const protectAbbrev = (b) => b.replace(/\b(U\.S|Figs?|Eqs?|et al|e\.g|i\.e|No|vs|approx|ca)\./g, (_, a) => `${a}${DOT}`);
const restore = (s) => s.split(DOT).join('.');
const sentencesOf = (b) => protectAbbrev(b).split(/(?<=[.!?])\s+(?=[A-Z(\[])/).map(restore).filter((x) => x.trim());
// Citations, cross-references, inline math and parentheses do not count toward a sentence's length.
const coreWords = (s) => s.replace(/\[[^\]]*@[^\]]*\]|@[\w:-]+|\$[^$]*\$|\([^()]*\)/g, ' ').split(/\s+/).filter((w) => /\w/.test(w)).length;

const excerpt = (s, at = 0, n = 90) => {
  const t = String(s).replace(/\s+/g, ' ').trim();
  const start = Math.max(0, at - 30);
  return (start > 0 ? '…' : '') + t.slice(start, start + n) + (start + n < t.length ? '…' : '');
};

/** Paragraphs of running text: no headings, figures, tables, captions, equations, divs or code. */
export function proseBlocks(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/```[\s\S]*?```/g, '').split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b && !/^(#|!\[|\||:::|: |Table:|\*Note|\$\$|<!--)/.test(b))
    .filter((b) => !/^\*\[/.test(b) && !b.includes('[AUTHORS TO'))
    // A paragraph that starts in lower case continues the sentence of a display equation ("where …").
    .filter((b) => !/^[a-z]/.test(b));
}

/** Over-precise numbers: more than three significant digits with three or more decimals (0.08469, 0.1271), or more than four in all (18.307). */
function overPrecise(s) {
  const out = [];
  const body = s.replace(/\[[^\]]*@[^\]]*\]|@[\w:-]+|\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  for (const m of body.matchAll(/(?<![\w.])-?\d+\.\d+/g)) {
    const digits = m[0].replace(/^-?0\.0*/, '').replace(/^-?/, '').replace('.', '').replace(/^0+/, '');
    const decimals = m[0].split('.')[1].length;
    if ((digits.length > 3 && decimals >= 3) || digits.length > 4) out.push(m[0]);
  }
  return out;
}

const words5 = (t) => (String(t).toLowerCase().match(/[a-z0-9]+/g) || []);
function shingles(ws, n = 5) {
  const out = new Set();
  for (let k = 0; k + n <= ws.length; k++) out.add(ws.slice(k, k + n).join(' '));
  return out;
}

/**
 * Style issues in one section's text. `others` maps the other written sections' ids to their text, for the
 * repetition check. At most `limit` issues are returned, most serious rules first.
 */
export function styleIssues(text, section, others = {}, limit = 40) {
  const src = String(text || '').replace(/\r\n/g, '\n');
  if (!src.trim()) return [];
  const issues = [];
  const add = (rule, ex, fix) => issues.push({ rule, excerpt: ex, fix });
  const blocks = proseBlocks(src);

  if (section === 'abstract') {
    const n = blocks.join(' ').split(/\s+/).filter(Boolean).length;
    if (n > 150) add('A', `${n} words`, 'Keep the abstract to 150 words at most, ending on the last concrete result');
    if (/\[@|@\w/.test(src)) add('A', 'citation in the abstract', 'The abstract has no citations');
  }

  const lines = src.split('\n');
  lines.forEach((line) => {
    const s = line.trim();
    if (!s || /^(#|!\[|\||:::|: |\$\$|<!--)/.test(s)) return;
    for (const m of s.matchAll(/\b(?:Sections? S?\d+(?:\.\d+)*|see (?:below|above)|in (?:this|the (?:next|following|previous)) section|as (?:described|discussed|shown) (?:above|below|earlier|later))/gi)) {
      add('B', m[0], 'Delete the pointer; cite only figures, tables and equations');
    }
    if (/^\*\*[^*]{2,80}[.:]\*\*/.test(s)) add('C', excerpt(s), 'No bold run-in labels: make the term the subject of the sentence, or use a ### subheading');
    const prose = s.replace(/\$[^$]*\$|\[[^\]]*\]|\([^()]*\)|https?:\/\/\S+|\b\d{1,2}:\d{2}\b/g, ' ');
    for (const m of prose.matchAll(/[A-Za-z)\]]:\s+[a-zA-Z]/g)) {
      add('C', excerpt(prose, m.index), 'No colon that sets up a point: write it as one sentence');
    }
    JUSTIFY.forEach((re) => { const m = s.match(re); if (m) add('D', m[0], 'Put the cause inside the sentence that reports the finding'); });
    if (/^([-*+]|\d+\.)\s/.test(s)) add('F', excerpt(s), 'No lists in the narrative: write sentences, or a table for many items');
    if (/\(i\)\s[\s\S]*\(ii\)\s/.test(s)) add('F', excerpt(s), 'No inline (i)/(ii) enumeration: write the items as a sentence');
  });

  for (const b of blocks) {
    const sents = sentencesOf(b);
    if (sents.length === 1 && b.split(/\s+/).length < 60) add('E', excerpt(b), 'One-sentence paragraph: develop the point (evidence, implication) or merge it');
    else if (sents.length && coreWords(sents[0]) < SHORT_WORDS) add('E', excerpt(sents[0]), 'Short paragraph opener: open with the subject and its specifics or the finding with its number');
    sents.slice(1).forEach((x) => {
      const w = coreWords(x);
      if (w > 0 && w < SHORT_WORDS) add('E', `${w} words: ${excerpt(x)}`, 'Join this short sentence to its neighbour with "and", "whereas" or a relative clause');
    });
    if (/^(?:As shown in )?(?:Figure|Fig\.|Table)\s*\d|^@(?:fig|tbl)-[\w-]+ (?:shows|presents|illustrates)/.test(b)) {
      add('P', excerpt(b), 'Lead with the finding and put the pointer last: "… increased by 12% (@fig-x)."');
    }
    for (const [re, fix] of AVOID_RE) {
      for (const m of b.matchAll(re)) add('W', excerpt(b, m.index), `"${m[0]}": ${fix}`);
    }
    if (['data', 'methods', 'results', 'discussion', 'conclusions', 'abstract', 'introduction'].includes(section)) {
      for (const [re, fix] of SOFTWARE) {
        // Methods may name each package once with its citation; flag code spans and plumbing everywhere.
        for (const m of b.matchAll(re)) add('S', excerpt(b, m.index), fix);
      }
    }
    for (const n of overPrecise(b)) add('N', n, 'Report the precision the data support: usually two or three significant digits (0.085, not 0.08469)');
    for (const [re, fix] of UNITS) for (const m of b.matchAll(re)) add('N', m[0], fix);
    for (const m of b.matchAll(/(?<![\w.-])\d+(?:\.\d+)?-\d+(?:\.\d+)?(?![\w-])/g)) {
      if (!/^\d{4}-\d{2}$/.test(m[0])) add('N', m[0], 'Ranges take an en dash (0.1–0.3) or "0.1 to 0.3 m"');
    }
  }

  // Repetition across sections: sentences whose five-word runs are mostly found in another section.
  const otherShingles = Object.entries(others)
    .filter(([id, t]) => id !== section && t)
    .map(([id, t]) => [id, shingles(words5(proseBlocks(t).join(' ')))]);
  if (otherShingles.length) {
    for (const b of blocks) {
      for (const x of sentencesOf(b)) {
        const sh = shingles(words5(x));
        if (sh.size < 6) continue;
        for (const [id, set] of otherShingles) {
          let hit = 0;
          for (const g of sh) if (set.has(g)) hit++;
          if (hit / sh.size >= 0.5) { add('R', excerpt(x), `Repeats the ${id} section: say it once, where it belongs`); break; }
        }
      }
    }
  }

  const order = 'ABRSDCEFPNW';
  issues.sort((a, b) => order.indexOf(a.rule) - order.indexOf(b.rule));
  const seen = new Set();
  return issues.filter((i) => { const k = `${i.rule}|${i.excerpt}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
}

/** Counts per rule, for a compact summary. */
export function styleSummary(issues) {
  const by = {};
  for (const i of issues) by[i.rule] = (by[i.rule] || 0) + 1;
  return by;
}
