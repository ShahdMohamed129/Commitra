(() => {
  'use strict';
  const S = window.CommitraServices;
  const paths = {
    home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',
    document: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v6h5M9 13h7M9 17h7"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    action: '<path d="M9 6h12M9 12h12M9 18h12M3 6l1.5 1.5L7 4M3 12l1.5 1.5L7 10M3 18l1.5 1.5L7 16"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    alert: '<path d="m12 3 10 18H2zM12 9v5M12 17h.01"/>',
    review: '<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5M11 8v4M11 15h.01"/>',
    upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2zM16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/>',
    workshop: '<path d="M3 4h18v12H3zM8 21l4-5 4 5M8 9h8"/>',
    link: '<path d="m10 14 4-4m-7 6-1 1a4 4 0 0 1-5-5l5-5a4 4 0 0 1 6 0m0 10a4 4 0 0 0 6 0l5-5a4 4 0 0 0-5-5l-1 1" transform="translate(1 0) scale(.92 1)"/>',
    edit: '<path d="m4 16 12-12 4 4L8 20H4zM13 7l4 4"/>',
    shield: '<path d="m12 3 8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z"/><path d="m8 12 3 3 5-6"/>',
    download: '<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
    file: '<path d="M6 3h8l5 5v13H6zM14 3v6h5"/>'
  };
  const icon = (name, size = '') => '<svg class="icon ' + size + '" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || paths.file) + '</svg>';
  const brand = '<svg class="brandmark" viewBox="0 0 36 36" aria-hidden="true"><rect x="3" y="3" width="25" height="27" rx="6" fill="#aeb4f5"/><rect x="8" y="7" width="25" height="27" rx="6" fill="#4146c7"/><path d="m14 20 4 4 9-11" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const nav = [['start','Start','home'],['review','Review Agreement','document'],['evidence','Evidence','layers'],['action','Action','action']];
  const types = { unique_people: 'Unique participants', workshops: 'Workshops', paired_assessments: 'Paired assessments', unsupported: 'Unsupported' };
  const storageKey = 'commitra-workspace-v1';
  let state = { requirements: S.initialRequirements(), runs: [], tasks: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved && Array.isArray(saved.requirements) && Array.isArray(saved.runs) && Array.isArray(saved.tasks)) state = saved;
  } catch (_) {}
  let page = 'start', selectedFile = null, fileError = '', busy = false, overlay = null, runIndex = null, activeClause = null, toastTimer;
  let lastFocus = null;
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch (_) {}
  }
  const confirmed = () => state.requirements.filter(r => r.confirmed && r.type !== 'unsupported');
  const latest = () => state.runs[state.runs.length - 1];
  const current = () => runIndex === null ? latest() : state.runs[runIndex];
  const stale = () => latest() && latest().signature !== signature();
  function signature() { return JSON.stringify(confirmed().map(({id,name,type,value,due}) => ({id,name,type,value,due}))); }
  const btn = (label, action, opts = '') => '<button type="button" class="btn ' + opts + '" data-act="' + action + '">' + label + '</button>';
  const link = (label, action) => '<button type="button" class="link" data-act="' + action + '">' + label + '</button>';
  const badge = (text, kind = 'neutral', ico = '') => '<span class="badge ' + kind + '">' + (ico ? icon(ico,'sm') : '') + esc(text) + '</span>';
  const status = f => badge(f.status, f.status === 'Supported by records' ? 'good' : f.status === 'Evidence gap' ? 'warn' : '', f.status === 'Supported by records' ? 'check' : f.status === 'Evidence gap' ? 'alert' : 'review');
  const box = (ico) => '<span class="icon-box">' + icon(ico) + '</span>';
  const issue = key => '<span class="issue">' + icon('link','sm') + esc(key) + '</span>';
  const date = d => d ? new Date(d).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}) : '';
  const due = d => d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : '';
  const head = (eyebrow,title,desc) => '<header class="page-head"><div class="eyebrow">' + eyebrow + '</div><h1 tabindex="-1">' + title + '</h1><p>' + desc + '</p></header>';
  const notice = (title,desc,kind='') => '<div class="notice ' + kind + '">' + icon(kind === 'good' ? 'check' : kind === 'warn' || kind === 'error' ? 'alert' : 'review') + '<div><strong>' + esc(title) + '</strong><p>' + esc(desc) + '</p></div></div>';
  function shell() {
    const n = nav.find(x => x[0] === page);
    document.getElementById('app').innerHTML = '<div class="shell"><aside class="sidebar"><div class="brand">' + brand + 'Commitra</div><div class="nav-label eyebrow">Workspace</div><nav class="nav" aria-label="Workspace navigation">' +
      nav.map(([id,label,ico]) => '<button type="button" data-act="nav:' + id + '" class="' + (page === id ? 'active' : '') + '" ' + (page === id ? 'aria-current="page"' : '') + '>' + icon(ico) + esc(label) + (id === 'action' && state.tasks.length ? '<span class="nav-count">' + state.tasks.length + '</span>' : '') + '</button>').join('') +
      '</nav><div class="side-foot"><span class="avatar">AM</span><div><strong>Alex Morgan</strong><p>Grant manager</p></div></div></aside><div class="workspace"><div class="topbar"><div class="crumb">' + icon('layers','sm') + '<span>Grant workspace</span>' + icon('chevron','sm') + '<strong>' + n[1] + '</strong></div><button type="button" class="demo-pill" data-act="demo"><span class="dot"></span> Local demo</button></div><main class="content">' +
      (page === 'start' ? startPage() : page === 'review' ? reviewPage() : page === 'evidence' ? evidencePage() : actionPage()) + '</main></div></div>';
    bindDrop();
  }
  function startPage() {
    const count = confirmed().length, run = latest();
    const next = count < state.requirements.length ? ['Review Grant Agreement','review','Review and confirm the grant requirements before checking evidence.'] :
      !run || stale() ? ['Upload evidence','evidence','Select a CSV to check against the confirmed requirements.'] : ['View findings','evidence','Inspect the latest findings and the records behind them.'];
    const steps = [
      ['Start','Grant context','start',count < state.requirements.length],['Review Agreement',count + ' of ' + state.requirements.length + ' confirmed','review',false],
      ['Evidence',run ? 'Verification available' : 'Awaiting evidence','evidence',count === state.requirements.length && !run],
      ['Action',state.tasks.length ? state.tasks.length + ' local follow-up(s)' : 'Manage follow-ups','action',!!run]
    ];
    return head('Grant workspace','Grant overview','Review the grant and track evidence against its requirements.') +
      '<div class="stack"><section class="panel"><div class="hero"><div class="hero-copy"><div class="eyebrow">Selected grant</div><h2>Community Skills Initiative</h2><div class="metadata">' + issue('DEMO-1') + badge('In progress','') + '<span class="person"><span class="avatar">AM</span>Alex Morgan</span></div></div><div class="hero-art" aria-hidden="true"><div class="art-sheet back"></div><div class="art-sheet"><div class="art-lines"><i></i><i></i><i></i><i style="width:65%"></i></div></div><div class="art-check">' + icon('check','lg') + '</div></div></div>' +
      '<div class="summary-grid"><div class="summary-cell">' + box('document') + '<div><strong>Agreement review</strong><p>' + count + ' of ' + state.requirements.length + ' requirements confirmed</p></div></div><div class="summary-cell">' + box('shield') + '<div><strong>Latest verification</strong><p>' + (run ? (stale() ? 'Outdated · Review required' : date(run.date)) : 'No verification yet') + '</p></div></div></div></section>' +
      '<section class="next"><div class="row">' + box('arrow') + '<div><h3>Next step</h3><p>' + next[2] + '</p></div></div>' + btn(next[0] + ' ' + icon('arrow','sm'),'nav:' + next[1],'primary') + '</section>' +
      '<section><div class="section-title"><div class="eyebrow">Workspace guide</div><h2>Grant workflow</h2></div><div class="panel workflow">' +
      steps.map(([label,desc,id,isCurrent],i) => '<div class="step ' + (isCurrent && (i !== 0 || count === 0 && !run) ? 'current' : '') + '"><div class="step-num">' + (i+1) + '</div><h3>' + label + '</h3><p>' + esc(desc) + '</p>' + link('Open ' + icon('arrow','sm'),'nav:' + id) + '</div>').join('') + '</div></section></div>';
  }
  function reviewPage() {
    return head('Agreement workspace','Review Agreement','Review the source and confirm each requirement before verification.') +
      '<div class="review-grid"><section class="panel pad source"><div class="eyebrow">Source document</div><h2>Agreement source</h2><p class="small">Community Skills Initiative · Manually supplied demo</p><div class="divider"></div>' +
      state.requirements.map(r => '<button type="button" class="source-clause ' + (activeClause === r.id ? 'selected' : '') + '" style="width:100%;text-align:left;border-left:0;border-right:0;border-bottom:0" data-act="clause:' + r.id + '"><strong>' + (r.clause ? 'Clause ' + esc(r.clause) : esc(r.name)) + '</strong><p>' + esc(r.quote) + '</p></button>').join('') +
      '</section><section class="stack" style="gap:14px"><div><div class="eyebrow">Requirement review</div><h2>Defined requirements</h2><p>' + confirmed().length + ' of ' + state.requirements.length + ' confirmed</p></div>' +
      (stale() ? notice('Requirements changed','The previous verification is outdated. Confirm changes and recheck.','warn') : '') +
      state.requirements.map(r => '<article id="req-' + r.id + '" class="panel pad"><div class="row between wrap"><span class="eyebrow">' + (r.clause ? 'Clause ' + esc(r.clause) : 'Agreement requirement') + '</span>' + badge(r.type === 'unsupported' ? 'Needs review' : r.confirmed ? 'Confirmed' : 'Review required',r.confirmed ? 'good' : '',r.confirmed ? 'check' : 'review') + '</div><h3 style="margin-top:8px">' + esc(r.name) + '</h3><div class="quote">“' + esc(r.quote) + '”</div><div class="req-meta"><span>Type · <strong>' + esc(types[r.type]) + '</strong></span><span>Required · <strong>' + (r.type === 'paired_assessments' ? 'Every participant' : esc(r.value)) + '</strong></span>' + (r.due ? '<span>Due · ' + due(r.due) + '</span>' : '') + '</div><div class="req-actions">' +
      btn(icon('edit','sm') + ' Edit','edit:' + r.id) + btn('Review ' + icon('arrow','sm'),'edit:' + r.id) + '</div></article>').join('') +
      '<div class="row between wrap">' + btn('Continue to Evidence ' + icon('arrow','sm'),'nav:evidence','primary') + '</div></section></div>';
  }
  function findingText(f) {
    if (f.type === 'unique_people') return f.gap ? f.gap + ' additional distinct participants are needed. Repeated IDs count once.' : 'Submitted records support the required distinct participant count.';
    if (f.type === 'workshops') return f.gap ? f.gap + ' additional workshops are needed in the submitted records.' : 'Submitted records support the required workshop count.';
    return f.gap ? f.gap + ' participants lack a completed pre-assessment and post-assessment pair.' : 'Every distinct participant has a completed assessment pair in the submitted records.';
  }
  function evidencePage() {
    const run = current(), last = latest(), ready = confirmed().length > 0;
    let upload = '<section class="panel pad"><div class="row between wrap"><div><h2>' + (last ? 'Evidence file' : 'Upload evidence') + '</h2><p>Choose a CSV of submitted records.</p></div>' + (last ? badge('Local CSV','') : '') + '</div><div style="height:16px"></div>';
    if (selectedFile) {
      upload += '<div class="file-row" id="drop">' + box('file') + '<div class="grow"><strong>' + esc(selectedFile.name) + '</strong><p class="small">CSV ready for verification · ' + Math.max(1,Math.round(selectedFile.size / 1024)) + ' KB · Drop a replacement here</p></div>' + btn('Replace file','browse') + '</div>';
    } else {
      upload += '<div class="drop" id="drop">' + box('upload') + '<strong>Drop a CSV file here</strong><p class="small">CSV files only</p>' + btn('Browse files','browse') + '</div>';
    }
    upload += '<input id="file-input" type="file" accept=".csv,text/csv" hidden>';
    if (fileError) upload += '<div style="margin-top:12px">' + notice('Unable to use this file',fileError,'error') + '</div>';
    if (!ready) upload += '<div style="margin-top:12px">' + notice('Confirmation required','Confirm at least one supported requirement before running verification.','warn') + '<div style="margin-top:8px">' + link('Review Agreement','nav:review') + '</div></div>';
    upload += '<div class="row between wrap" style="margin-top:16px"><div class="sample-links"><span>Load demo</span>' + link('Initial CSV','load:initial') + link('Updated CSV','load:updated') + link(icon('download','sm') + ' Download initial','sample:initial') + link(icon('download','sm') + ' Download updated','sample:updated') + '</div>' +
      '<button class="btn primary" data-act="verify" ' + (!selectedFile || !ready || busy ? 'disabled' : '') + '>' + icon('shield','sm') + ' ' + (busy ? 'Running verification…' : last ? 'Run verification again' : 'Run verification') + '</button></div></section>';
    return head('Evidence workspace','Evidence','Check submitted records against confirmed grant requirements.') + '<div class="stack">' + upload +
      (busy ? '<section class="panel pad"><h2>Running verification</h2><div class="skeleton"></div><div class="skeleton"></div></section>' : run ? results(run) : '<section class="panel empty">' + box('layers') + '<h2>No verification yet</h2><p>Confirm requirements, select a CSV and run verification to see evidence findings.</p></section>') + '</div>';
  }
  function results(run) {
    const index = state.runs.indexOf(run), previous = index !== state.runs.length - 1;
    const allSupported = run.findings.every(f => !f.gap);
    return '<section class="stack" style="gap:16px"><div class="row between wrap"><div><div class="eyebrow">Verification results</div><h2>' + (previous ? 'Previous verification' : 'Latest verification') + ' ' + (index > 0 && !previous ? badge('Updated','') : '') + '</h2><div class="run-meta">' + esc(run.filename) + ' · ' + date(run.date) + '</div></div>' +
      (state.runs.length > 1 ? btn(previous ? 'View latest' : 'View previous','history:' + (previous ? 'latest' : 'previous')) : '') + '</div>' +
      (stale() && !previous ? notice('Verification is outdated','Requirements changed after this run. Confirm current requirements and recheck.','warn') : '') +
      (allSupported && run.findings.length === 3 ? notice('All three reviewed requirements are supported by the submitted records.','Findings reflect the records provided. Commitra does not independently certify real-world activity.','good') : '') +
      '<div class="metrics">' + run.findings.map(f => '<div class="panel metric"><div class="eyebrow">' + esc(f.type === 'unique_people' ? 'Unique participants' : f.type === 'workshops' ? 'Workshops' : 'Completed assessment pairs') + '</div><div class="value">' + f.observed + ' <span>/ ' + f.required + '</span></div>' + status(f) + '<p>' + (f.gap ? f.gap + (f.type === 'paired_assessments' ? ' pairs missing' : f.type === 'workshops' ? ' workshops missing' : ' participants missing') : 'Requirement supported') + '</p></div>').join('') + '</div>' +
      '<div class="small muted">' + run.total + ' records · ' + run.unique + ' unique participants · ' + run.repeated + ' repeated records</div>' +
      '<section><div class="section-title"><h2>Requirement findings</h2><p>Inspect the evidence behind each result.</p></div><div class="panel">' +
      run.findings.map(f => '<article class="finding">' + box(f.type === 'unique_people' ? 'users' : f.type === 'workshops' ? 'workshop' : 'document') +
      '<div class="grow"><div class="row wrap"><h3>' + esc(f.name) + '</h3>' + status(f) + '</div>' + (f.clause ? '<div class="small muted">Clause ' + esc(f.clause) + '</div>' : '') + '<p><strong>' + f.observed + ' observed / ' + f.required + ' required.</strong> ' + esc(findingText(f)) + '</p></div>' +
      btn('View details','detail:' + f.id) + '</article>').join('') + '</div></section><p class="small">Findings reflect submitted records. Commitra does not independently certify real-world activity.</p></section>';
  }
  function actionPage() {
    const run = latest(), gaps = run ? run.findings.filter(f => f.gap) : [];
    const ids = new Set(gaps.map(f => f.id));
    const items = gaps.map(f => ({f,task:state.tasks.find(t => t.requirementId === f.id)}));
    state.tasks.filter(t => !ids.has(t.requirementId)).forEach(t => items.push({f:{id:t.requirementId,name:t.name},task:t}));
    return head('Follow-up workspace','Action','Track follow-up work for evidence gaps.') +
      '<div class="stack"><section class="panel pad"><div class="row between wrap"><div><h2>Jira follow-ups</h2><p>Simulated tasks are stored in this browser only.</p></div>' + badge('Local simulation','') + '</div></section>' +
      (items.length ? '<div class="panel">' + items.map(({f,task}) => '<article class="finding">' + box('action') + '<div class="grow"><h3>' + esc(f.name) + '</h3><p>' + (task ? esc(task.summary) : esc(findingText(f))) + '</p>' + (task ? '<div class="row" style="margin-top:8px">' + issue(task.key) + badge(task.status,'') + '</div>' : badge('Evidence gap','warn','alert')) + '</div>' +
      btn(task ? 'View local task' : 'Create follow-up',task ? 'task:' + task.key : 'follow:' + f.id,task ? '' : 'primary') + '</article>').join('') + '</div>' :
      '<section class="panel empty">' + box('action') + '<h2>No follow-ups to show</h2><p>' + (run ? 'The latest verification has no evidence gaps.' : 'Run a verification to identify evidence gaps that need follow-up.') + '</p>' + btn('Go to Evidence','nav:evidence') + '</section>') + '</div>';
  }
  const overlayRoot = document.getElementById('overlays');
  function closeOverlay() {
    overlayRoot.innerHTML = ''; overlay = null;
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  }
  function showOverlay(kind, title, body, foot, drawer = false) {
    if (!overlay) lastFocus = document.activeElement;
    overlay = kind;
    overlayRoot.innerHTML = '<div class="backdrop ' + (drawer ? 'drawer-bg' : '') + '" id="backdrop"><section class="' + (drawer ? 'drawer' : 'dialog') + '" role="dialog" aria-modal="true" aria-labelledby="overlay-title">' +
      '<header class="overlay-head"><h2 id="overlay-title">' + esc(title) + '</h2>' + btn(icon('close'),'close','icon-btn') + '</header>' +
      '<div class="overlay-body">' + body + '</div>' + (foot ? '<footer class="overlay-foot">' + foot + '</footer>' : '') + '</section></div>';
    overlayRoot.querySelector('[data-act="close"]').setAttribute('aria-label','Close dialog');
    document.body.style.overflow = 'hidden';
    overlayRoot.querySelector('button').focus();
  }
  function editRequirement(id) {
    const r = state.requirements.find(x => x.id === id); if (!r) return;
    showOverlay('edit:' + id, 'Review requirement',
      '<div class="eyebrow">' + (r.clause ? 'Clause ' + esc(r.clause) : 'Agreement source') + '</div><div class="quote">“' + esc(r.quote) + '”</div>' +
      '<p>Review the suggested values and confirm them before verification.</p><form id="req-form">' +
      '<div class="field"><label for="req-name">Requirement name</label><input id="req-name" name="name" required value="' + esc(r.name) + '"></div>' +
      '<div class="field"><label for="req-type">Requirement type</label><select id="req-type" name="type">' +
      Object.entries(types).map(([k,v]) => '<option value="' + k + '" ' + (r.type === k ? 'selected' : '') + '>' + v + '</option>').join('') + '</select></div>' +
      '<div class="field" id="value-field"><label for="req-value">Required value</label><input id="req-value" name="value" type="number" min="1" step="1" value="' + esc(r.value || 1) + '"></div>' +
      '<div class="field"><label for="req-due">Due date (optional)</label><input id="req-due" name="due" type="date" value="' + esc(r.due) + '"></div>' +
      '<div id="type-note"></div></form>',
      btn('Cancel','close') + btn('Save changes','save-req:' + id) + btn('Confirm requirement','confirm-req:' + id,'primary'), true);
    const select = document.getElementById('req-type');
    function updateType() {
      const type = select.value, input = document.getElementById('req-value');
      document.getElementById('value-field').style.display = type === 'paired_assessments' || type === 'unsupported' ? 'none' : '';
      input.required = type !== 'paired_assessments' && type !== 'unsupported';
      document.getElementById('type-note').innerHTML = type === 'unsupported' ? notice('Needs review','Unsupported requirements cannot be confirmed.','warn') : type === 'paired_assessments' ? notice('Required condition','Every distinct participant needs a completed pre-assessment and post-assessment.') : '';
      overlayRoot.querySelector('[data-act^="confirm-req:"]').disabled = type === 'unsupported';
    }
    select.addEventListener('change',updateType); updateType();
    document.getElementById('req-form').addEventListener('submit', e => { e.preventDefault(); saveRequirement(id,true); });
  }
  function saveRequirement(id, confirm) {
    const form = document.getElementById('req-form'); if (!form || !form.reportValidity()) return;
    const data = new FormData(form), r = state.requirements.find(x => x.id === id);
    if (!r || !String(data.get('name')).trim()) return;
    const next = { name: String(data.get('name')).trim(), type: data.get('type'), value: ['paired_assessments','unsupported'].includes(data.get('type')) ? '' : Number(data.get('value')), due: data.get('due') };
    const changed = Object.keys(next).some(k => r[k] !== next[k]);
    Object.assign(r,next);
    r.confirmed = confirm && r.type !== 'unsupported' ? true : changed ? false : r.confirmed;
    save(); closeOverlay(); shell(); toast(confirm ? 'Requirement confirmed' : 'Requirement saved');
  }
  function inspect(id) {
    const run = current(), f = run && run.findings.find(x => x.id === id); if (!f) return;
    let rows = run.rows;
    if (f.type === 'paired_assessments' && f.gap) {
      const complete = new Map();
      rows.forEach(r => { const p = complete.get(r.participant_id) || [false,false]; p[0] ||= r.pre_assessment.toLowerCase() === 'yes'; p[1] ||= r.post_assessment.toLowerCase() === 'yes'; complete.set(r.participant_id,p); });
      rows = rows.filter(r => !complete.get(r.participant_id).every(Boolean));
    }
    const sample = rows.slice(0,12);
    showOverlay('detail:' + id, f.name,
      status(f) + '<h3>Reviewed requirement</h3><div class="eyebrow">' + (f.clause ? 'Clause ' + esc(f.clause) : 'Agreement requirement') + '</div><div class="quote">“' + esc(f.quote) + '”</div>' +
      '<p>' + esc(types[f.type]) + ' · ' + (f.type === 'paired_assessments' ? 'Every participant' : 'Required ' + f.required) + (f.due ? ' · Due ' + due(f.due) : '') + '</p>' +
      '<h3>Finding</h3><div class="inset"><strong>' + f.observed + ' observed / ' + f.required + ' required</strong><p>' + esc(findingText(f)) + '</p></div>' +
      '<h3>Evidence samples</h3><p class="small" style="margin-bottom:10px">Showing ' + sample.length + ' of ' + rows.length + ' relevant records. Samples illustrate the submitted data.</p>' +
      '<div class="table-wrap"><table><thead><tr><th>Line</th><th>Participant ID</th><th>Workshop ID</th><th>Pre</th><th>Post</th></tr></thead><tbody>' +
      sample.map(r => '<tr><td>' + r.line + '</td><td>' + esc(r.participant_id) + '</td><td>' + esc(r.workshop_id) + '</td><td>' + esc(r.pre_assessment) + '</td><td>' + esc(r.post_assessment) + '</td></tr>').join('') + '</tbody></table></div>',
      btn('Close','close') + (f.gap && run === latest() && !stale() ? btn('Create follow-up','follow:' + id,'primary') : ''), true);
  }
  function follow(id) {
    const f = latest()?.findings.find(x => x.id === id);
    if (!f || !f.gap || stale()) { toast('Recheck current requirements before creating a follow-up'); return; }
    const existing = state.tasks.find(t => t.requirementId === id);
    if (existing) { taskView(existing.key); return; }
    const summary = f.type === 'unique_people' ? 'Collect evidence for ' + f.gap + ' additional distinct participants' : f.type === 'paired_assessments' ? 'Complete ' + f.gap + ' missing assessment pairs' : 'Collect evidence for ' + f.gap + ' additional workshops';
    showOverlay('follow:' + id,'Create Jira follow-up',
      '<p>Create a simulated Jira task to follow up on this evidence gap?</p><div class="row wrap" style="margin:14px 0">' + issue('DEMO-1') + badge(f.name,'') + '</div>' +
      '<div class="inset"><strong>Evidence gap</strong><p>' + esc(findingText(f)) + '</p></div>' +
      '<div class="field"><label for="task-summary">Follow-up summary</label><textarea id="task-summary" rows="3" required>' + esc(summary) + '</textarea></div><p class="small">This demo stores the task locally. No Jira issue will be created.</p>',
      btn('Cancel','close') + btn('Create follow-up','create:' + id,'primary'));
  }
  function createTask(id) {
    const input = document.getElementById('task-summary'); if (!input || !input.reportValidity() || !input.value.trim()) return;
    const f = latest()?.findings.find(x => x.id === id); if (!f || stale()) return;
    const result = S.createFollowup(f,input.value.trim(),state.tasks);
    if (!result.reused) state.tasks.push(result.task);
    save(); closeOverlay(); shell();
    showOverlay('success','Follow-up ' + (result.reused ? 'already exists' : 'created'),
      notice(result.reused ? 'Existing local task' : 'Local follow-up created','This is a simulated task stored in this browser. No Jira issue was created.','good') +
      '<div class="inset" style="margin-top:14px">' + issue(result.task.key) + '<h3>' + esc(result.task.summary) + '</h3><p>' + esc(result.task.name) + ' · Open</p></div>',
      btn('View local task','task:' + result.task.key) + btn('Done','close','primary'));
  }
  function taskView(key) {
    const task = state.tasks.find(t => t.key === key); if (!task) return;
    showOverlay('task:' + key,'Local follow-up',
      '<div class="row wrap">' + issue(task.key) + badge(task.status,'') + '</div><h3>' + esc(task.summary) + '</h3><p>Related requirement · ' + esc(task.name) + '</p><p class="small" style="margin-top:12px">Simulated task · ' + date(task.date) + '</p>',
      btn('Close','close','primary'));
  }
  function toast(message) {
    const root = document.getElementById('announcements');
    root.innerHTML = '<div class="toast">' + icon('check','sm') + ' ' + esc(message) + '</div>';
    clearTimeout(toastTimer); toastTimer = setTimeout(() => root.innerHTML = '',3200);
  }
  async function selectFile(file) {
    if (!file || busy) return;
    fileError = ''; selectedFile = null;
    if (!/\.csv$/i.test(file.name)) { fileError = 'CSV file required. Select a file with the .csv extension.'; shell(); return; }
    busy = true; shell();
    try {
      const text = await file.text();
      const rows = S.parseCSV(text);
      selectedFile = { name: file.name, size: file.size, rows };
    } catch (e) { fileError = e.message || 'The CSV could not be read.'; }
    finally { busy = false; shell(); }
  }
  function bindDrop() {
    const drop = document.getElementById('drop'), input = document.getElementById('file-input');
    if (input) input.addEventListener('change', e => selectFile(e.target.files[0]));
    if (!drop) return;
    ['dragenter','dragover'].forEach(name => drop.addEventListener(name,e => { e.preventDefault(); drop.classList.add('drag'); }));
    ['dragleave','drop'].forEach(name => drop.addEventListener(name,e => { e.preventDefault(); drop.classList.remove('drag'); }));
    drop.addEventListener('drop',e => selectFile(e.dataTransfer.files[0]));
  }
  function loadSample(updated) {
    const csv = S.sampleCSV(updated);
    selectedFile = {name: updated ? 'community-evidence-updated.csv' : 'community-evidence-initial.csv',size: new Blob([csv]).size,rows:S.parseCSV(csv)};
    fileError = ''; shell(); toast('Demo CSV ready for verification');
  }
  async function verify() {
    if (!selectedFile || !confirmed().length || busy) return;
    busy = true; shell();
    await new Promise(resolve => setTimeout(resolve,550));
    try {
      const run = S.verify(selectedFile.rows,confirmed(),selectedFile.name);
      run.signature = signature(); state.runs.push(run);
      if (state.runs.length > 10) state.runs.shift();
      runIndex = null; save(); toast('Verification complete');
    } catch (e) { fileError = 'Verification could not finish. Previous results are preserved.'; }
    finally { busy = false; shell(); }
  }
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) { if (e.target.id === 'backdrop') closeOverlay(); return; }
    if (el.disabled) return;
    const [act,id] = el.dataset.act.split(':');
    switch (act) {
      case 'nav':
        closeOverlay(); page = id; runIndex = null; shell(); window.scrollTo(0,0); document.querySelector('h1')?.focus(); break;
      case 'clause':
        activeClause = id; shell(); document.getElementById('req-' + id)?.scrollIntoView({behavior:'smooth',block:'nearest'}); break;
      case 'edit': editRequirement(id); break;
      case 'save-req': saveRequirement(id,false); break;
      case 'confirm-req': saveRequirement(id,true); break;
      case 'close': closeOverlay(); break;
      case 'browse': document.getElementById('file-input')?.click(); break;
      case 'sample': S.downloadSample(id === 'updated'); break;
      case 'load': loadSample(id === 'updated'); break;
      case 'verify': verify(); break;
      case 'detail': inspect(id); break;
      case 'follow': follow(id); break;
      case 'create': createTask(id); break;
      case 'task': taskView(id); break;
      case 'demo':
        showOverlay('demo','Local demo workspace',
          '<p>Requirements, verification history and simulated follow-ups are saved in this browser. Resetting restores the initial workspace.</p>',
          btn('Cancel','close') + btn('Reset demo','reset','primary')); break;
      case 'reset':
        state = { requirements: S.initialRequirements(), runs: [], tasks: [] };
        selectedFile = null; fileError = ''; runIndex = null; activeClause = null;
        save(); closeOverlay(); page = 'start'; shell(); window.scrollTo(0,0); toast('Demo workspace reset'); break;
      case 'history':
        runIndex = id === 'latest' ? null : Math.max(0,state.runs.length - 2); shell(); break;
    }
  });
  document.addEventListener('keydown', e => {
    if (!overlay) return;
    if (e.key === 'Escape') { closeOverlay(); return; }
    if (e.key === 'Tab') {
      const focusable = [...overlayRoot.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')].filter(el => el.getClientRects().length);
      const first = focusable[0], last = focusable[focusable.length-1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  shell();
})();
