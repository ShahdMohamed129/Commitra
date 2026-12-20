'use strict';

// Pure business logic: no Forge calls, network requests, or storage.
// This makes the calculations independently testable.
class EvidenceError extends Error {
  constructor(line, message) {
    super(message);
    this.name = 'EvidenceError';
    this.code = 'INVALID_CSV';
    this.line = line;
  }
}

// Parse ordinary CSV, including quoted fields, escaped quotes, a UTF-8 BOM,
// LF/CRLF line endings, and line breaks inside a quoted field.
function parseCsv(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new EvidenceError(1, 'The attendance register is empty.');
  }

  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const output = [];
  let cells = [];
  let field = '';
  let line = 1;
  let startLine = 1;
  let state = 'start'; // start, unquoted, quoted, afterQuote
  let recordStarted = false;

  function endField() {
    cells.push(field);
    field = '';
    state = 'start';
  }

  function endRecord() {
    endField();
    if (recordStarted || cells.some(value => value.trim() !== '')) {
      output.push({ line: startLine, cells });
    }
    cells = [];
    recordStarted = false;
  }

  for (const ch of text) {
    if (state === 'quoted') {
      if (ch === '"') state = 'afterQuote';
      else {
        field += ch;
        if (ch === '\n') line++;
      }
      continue;
    }
    if (state === 'afterQuote' && ch === '"') {
      field += '"';
      state = 'quoted';
      continue;
    }
    if (ch === ',') {
      recordStarted = true;
      endField();
    } else if (ch === '\n') {
      endRecord();
      line++;
      startLine = line;
    } else if (state === 'afterQuote') {
      throw new EvidenceError(line, 'Unexpected text after a closing quote.');
    } else if (ch === '"') {
      if (state !== 'start') throw new EvidenceError(line, 'Unexpected quote in CSV field.');
      state = 'quoted';
      recordStarted = true;
    } else {
      field += ch;
      state = 'unquoted';
      if (ch.trim()) recordStarted = true;
    }
  }
  if (state === 'quoted') throw new EvidenceError(startLine, 'Unclosed quoted field.');
  if (recordStarted || cells.length || field) endRecord();
  if (!output.length) throw new EvidenceError(1, 'The attendance register is empty.');
  return output;
}

function readEvidence(csvText) {
  const [header, ...records] = parseCsv(csvText);
  const names = header.cells.map(value => value.trim().toLowerCase());
  const required = ['participant_id', 'workshop_id', 'pre', 'post'];
  if (new Set(names).size !== names.length) {
    throw new EvidenceError(header.line, 'Repeated column names.');
  }
  for (const name of required) {
    if (!names.includes(name)) throw new EvidenceError(header.line, 'Missing column: ' + name);
  }
  if (!records.length) throw new EvidenceError(header.line + 1, 'No attendance rows found.');

  return records.map(({ line, cells }) => {
    if (cells.length !== names.length) {
      throw new EvidenceError(line, 'Expected ' + names.length + ' columns.');
    }
    const get = name => cells[names.indexOf(name)].trim();
    for (const name of ['participant_id', 'workshop_id']) {
      if (!get(name)) throw new EvidenceError(line, 'Missing ' + name + '.');
    }
    const flag = name => {
      const value = get(name).toLowerCase();
      if (value !== 'yes' && value !== 'no') {
        throw new EvidenceError(line, name + ' must be yes or no.');
      }
      return value === 'yes';
    };
    return {
      line,
      participantId: get('participant_id'),
      workshopId: get('workshop_id'),
      pre: flag('pre'),
      post: flag('post'),
    };
  });
}

function verifyEvidence(rules, csvText) {
  const rows = readEvidence(csvText);
  const people = new Map();
  const workshops = new Set();

  for (const row of rows) {
    workshops.add(row.workshopId);
    if (!people.has(row.participantId)) {
      people.set(row.participantId, { pre: false, post: false, rows: [] });
    }
    const person = people.get(row.participantId);
    person.pre ||= row.pre;
    person.post ||= row.post;
    person.rows.push(row);
  }

  const repeated = [...people.values()].filter(person => person.rows.length > 1);
  const missingPairs = [...people.values()].filter(person => !person.pre || !person.post);
  const paired = people.size - missingPairs.length;

  const counts = {
    rows: rows.length,
    uniqueParticipants: people.size,
    repeatRows: rows.length - people.size,
    workshops: workshops.size,
    pairedAssessments: paired,
    missingAssessmentPairs: missingPairs.length,
  };

  const examplesFor = groups => [...groups].sort((a, b) => a.rows[0].participantId.localeCompare(b.rows[0].participantId)).slice(0, 3).flatMap(person => person.rows.slice(0, 3));

  const findings = rules.map(rule => {
    const base = { ruleId: rule.id, clause: rule.clause, quote: rule.quote };
    const review = message => ({
      ...base,
      state: 'review',
      observed: null,
      required: null,
      gap: null,
      message,
      exampleRows: [],
    });
    if (rule.confirmed !== true) return review('Confirm this requirement before checking it.');

    let observed;
    let required = rule.minimum;
    let exampleRows = [];
    switch (rule.kind) {
      case 'unique_people':
        observed = people.size;
        exampleRows = examplesFor(repeated);
        break;
      case 'workshops':
        observed = workshops.size;
        break;
      case 'paired_assessments':
        observed = paired;
        if (required === null) required = people.size;
        exampleRows = examplesFor(missingPairs);
        break;
      default:
        return review('This requirement needs manual review.');
    }
    if (!Number.isSafeInteger(required) || required < 0) {
      return review('Enter a valid whole-number requirement.');
    }

    const gap = Math.max(required - observed, 0);
    const unit = {
      unique_people: 'distinct participants',
      workshops: 'distinct workshops',
      paired_assessments: 'complete assessment pairs',
    }[rule.kind];
    return {
      ...base, observed, required, gap,
      state: gap ? 'gap' : 'supported',
      message: gap
        ? 'The register supports ' + observed + ' of ' + required + ' ' + unit + '. Gap: ' + gap + '.'
        : 'The register supports ' + observed + ' ' + unit + ', meeting the target of ' + required + '.',
      exampleRows,
    };
  });
  return { counts, findings };
}

module.exports = { EvidenceError, readEvidence, verifyEvidence };

