/* Local frontend services. No network requests or Jira connections. */
window.CommitraServices = (() => {
  const initialRequirements = () => [
    { id: 'reach', name: 'Participant Reach', clause: '4.1', type: 'unique_people', value: 500, due: '2026-12-15', quote: 'The grantee must document at least 500 distinct participants by 15 December 2026.', confirmed: false },
    { id: 'workshops', name: 'Workshops', clause: '', type: 'workshops', value: 25, due: '', quote: 'The grantee must deliver 25 workshops.', confirmed: false },
    { id: 'assessments', name: 'Paired Assessments', clause: '', type: 'paired_assessments', value: '', due: '', quote: 'Every participant must have a completed pre-assessment and post-assessment pair.', confirmed: false }
  ];
  const headers = ['participant_id', 'workshop_id', 'pre_assessment', 'post_assessment'];
  function sampleCSV(updated = false) {
    const lines = [headers.join(',')];
    const count = updated ? 500 : 437;
    for (let i = 0; i < (updated ? 563 : 500); i++) {
      const person = i % count;
      const complete = updated || person < 391;
      lines.push(['P' + String(person + 1).padStart(4, '0'), 'W' + String(i % 25 + 1).padStart(2, '0'), complete ? 'Yes' : 'No', complete ? 'Yes' : 'No'].join(','));
    }
    return lines.join('\n');
  }
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const rows = []; let row = [], cell = '', quoted = false, closed = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') { quoted = false; closed = true; }
        else cell += c;
      } else if (c === '"') {
        if (cell || closed) throw Error('Invalid CSV format. Check the quotation marks.');
        quoted = true;
      } else if (c === ',' || c === '\n' || c === '\r') {
        row.push(cell.trim()); cell = ''; closed = false;
        if (c !== ',') {
          if (c === '\r' && text[i + 1] === '\n') i++;
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else {
        if (closed && c.trim()) throw Error('Invalid CSV format. Check the quotation marks.');
        cell += c;
      }
    }
    if (quoted) throw Error('Invalid CSV format. A quoted field is not closed.');
    row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
    if (!rows.length) throw Error('No records found. The CSV is empty.');
    const names = rows.shift().map(s => s.toLowerCase());
    const missing = headers.filter(h => !names.includes(h));
    if (missing.length) throw Error('Required columns missing: ' + missing.join(', ') + '.');
    if (!rows.length) throw Error('No records found. Add evidence rows to the CSV.');
    return rows.map((r, index) => {
      if (r.length !== names.length) throw Error('Invalid CSV format. Column count differs at record ' + (index + 2) + '.');
      const obj = Object.fromEntries(names.map((n, i) => [n, r[i]]));
      if (!obj.participant_id || !obj.workshop_id || !/^(yes|no)$/i.test(obj.pre_assessment) || !/^(yes|no)$/i.test(obj.post_assessment))
        throw Error('Invalid evidence at record ' + (index + 2) + '. Provide IDs and Yes or No for assessments.');
      return { ...obj, line: index + 2 };
    });
  }
  function verify(rows, requirements, filename) {
    const people = new Map(), workshops = new Set();
    rows.forEach(r => {
      const p = people.get(r.participant_id) || { pre: false, post: false };
      p.pre ||= r.pre_assessment.toLowerCase() === 'yes';
      p.post ||= r.post_assessment.toLowerCase() === 'yes';
      people.set(r.participant_id, p); workshops.add(r.workshop_id);
    });
    const paired = [...people.values()].filter(p => p.pre && p.post).length;
    const findings = requirements.filter(r => r.confirmed).map(r => {
      const observed = r.type === 'unique_people' ? people.size : r.type === 'workshops' ? workshops.size : paired;
      const required = r.type === 'paired_assessments' ? people.size : Number(r.value);
      return { ...r, observed, required, gap: Math.max(0, required - observed), status: observed >= required ? 'Supported by records' : 'Evidence gap' };
    });
    return { filename, date: new Date().toISOString(), total: rows.length, unique: people.size, repeated: rows.length - people.size, workshops: workshops.size, paired, findings, rows };
  }
  function createFollowup(finding, summary, tasks) {
    const existing = tasks.find(t => t.requirementId === finding.id);
    if (existing) return { task: existing, reused: true };
    return { task: { key: 'DEMO-' + (tasks.length + 2), requirementId: finding.id, name: finding.name, summary, status: 'Open', date: new Date().toISOString() }, reused: false };
  }
  function downloadSample(updated) {
    const blob = new Blob([sampleCSV(updated)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = updated ? 'community-evidence-updated.csv' : 'community-evidence-initial.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { initialRequirements, sampleCSV, parseCSV, verify, createFollowup, downloadSample };
})();
