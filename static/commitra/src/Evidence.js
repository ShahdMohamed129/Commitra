import React, { useCallback, useState } from 'react';
import { currentRun, formatDate, label, pageId } from './api';
import { AgentButton, Badge, Button, Card, Empty, ErrorBox, External, Field, Modal, Notice, Disclaimer, useConfirmation } from './ui';
import samples from './samples.json';
import {EvidenceInsights} from './Insights';
export function Evidence({
  grant,
  client,
  refresh,
  setGlobalBusy,
  onAgreement,
  onOverview,
  sample=false
}) {
  const [csv, setCsv] = useState(''),
    [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    [note, setNote] = useState('');
  const [follow, setFollow] = useState(null);
  const run = currentRun(grant);
  const canCheck = !!grant.revision && !grant.sourceRef?.needsReview && grant.rules.some(r => r.confirmed && r.kind !== 'unsupported');
  const close = useCallback(() => {
    setFollow(null);
  }, []);
  async function perform(fn) {
    setBusy(true);
    setGlobalBusy(true);
    setError(null);
    setNote('');
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      setGlobalBusy(false);
    }
  }
  function loadSample(which) {
    setCsv(samples[which]);
    setName(which === 'initial' ? '01-initial.csv (fictional)' : '02-reconciled.csv (fictional)');
    setError(null);
  }
  async function loadFile(file) {
    if (!file) return;
    try {
      if (file.size > 200000) throw new Error('Choose a CSV register of at most 200 KB.');
      const txt = await file.text();
      setCsv(txt);
      setName(file.name);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }
  async function check() {
    await perform(async () => {
      await client.call('runCheck', {
        issueKey: grant.issue.key,
        revision: grant.revision,
        csvText: csv
      });
      setNote('Evidence check completed. The latest findings are saved.');
      await refresh();
    });
  }
  async function create() {
    await perform(async () => {
      const result = await client.call('createFollowUp', {
        issueKey: grant.issue.key,
        runId: run.runId,
        ruleId: follow.ruleId,
        confirmed: true
      });
      setFollow(null);
      setNote(result.reused ? 'Existing follow-up reused: ' + result.issueKey : 'Created Jira follow-up ' + result.issueKey);
      await refresh();
    });
  }
  return <div className="stack">
    {grant.stale && <Notice tone="warning"><strong>Previous evidence check is stale.</strong> {grant.sourceRef?.needsReview ? 'Review the updated agreement, then recheck the register.' : 'Run a new check for the current commitments using the latest cumulative register.'} {grant.latestRun?.checkedAt&&<>Last check: {formatDate(grant.latestRun.checkedAt)}. </>}Earlier counts are not shown as current evidence.</Notice>}
    {run&&<EvidenceInsights run={run} rules={grant.rules} followUps={grant.followUps} onTask={busy?null:f=>{setError(null);setFollow(f)}}/>}
    <Card title="Add evidence" subtitle="Upload the latest cumulative attendance register to check your approved commitments." action={onOverview&&<Button variant="quiet" icon="back" onClick={onOverview} disabled={busy}>Back to grant workspace</Button>}>
      {!canCheck && <Notice tone="warning">Approve at least one commitment that can be checked automatically against the current agreement before adding evidence. <Button variant="quiet" onClick={onAgreement}>Review agreement</Button></Notice>}
      <div className="upload-card">
        <div><strong>Attendance evidence</strong><p className="muted">Upload an attendance register in CSV format. Commitra checks unique participant and workshop IDs and recorded pre/post assessments.</p></div>
        <Field label="Choose evidence file"><input type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{loadFile(e.target.files[0]);e.target.value=''}}/></Field>
        {name&&<Notice tone="success">Ready to check: {name}</Notice>}
        <details className="source-preview"><summary>Get a register template</summary><p>Use these columns and yes/no assessment flags. Enter your real records in place of the fictional example, then save as CSV.</p><a className="btn secondary" download="commitra-evidence-template.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent('participant_id,workshop_id,pre,post\nP001,W01,yes,no\n')}>Download CSV template</a><pre>participant_id,workshop_id,pre,post{'\n'}P001,W01,yes,no</pre></details>
        <details className="source-preview"><summary>Paste a register instead</summary><Field label="CSV data"><textarea rows={4} disabled={busy} value={csv} onChange={e=>{setCsv(e.target.value);setName('Pasted register')}} placeholder={'participant_id,workshop_id,pre,post\nP001,W01,yes,no'}/></Field></details>
        <details className="demo-examples" open={sample||grant.issue.summary.toLowerCase().includes('fictional sample')||undefined}><summary>Try fictional evidence</summary><p className="muted">Use the initial register to discover gaps, then the corrected register to recheck. These are fictional records.</p><div className="actions"><Button disabled={busy} onClick={()=>loadSample('initial')}>Initial demo CSV</Button><Button disabled={busy} onClick={()=>loadSample('corrected')}>Corrected demo CSV</Button></div></details>
      </div>
      <div className="save-bar"><span>{name || 'No register selected'}</span><Button variant="primary" icon="check" disabled={busy || !csv.trim() || !canCheck} onClick={check}>{busy ? 'Checking…' : 'Run evidence check'}</Button></div>
      <ErrorBox error={error} />{note && <Notice tone="success">{note}</Notice>}
    </Card>
    {run ? <><Card title="What the evidence supports" subtitle={'Checked ' + formatDate(run.checkedAt)} action={<AgentButton client={client} prompt={'Explain the latest verified evidence coverage, gaps, source references and corrective tasks for grant ' + grant.issue.key + '.'} children="Explain findings" />}>
      <div className="table-wrap"><table><thead><tr><th>Obligation</th><th>Required</th><th>Observed</th><th>Gap</th><th>Status</th><th>Follow-up</th></tr></thead><tbody>{run.findings.map(f => <tr key={f.ruleId}><td className="finding-cell"><strong>Clause {f.clause}</strong>{f.sourcePages?.length > 0 && <small>PDF page {f.sourcePages.join(', ')}</small>}<p>{f.quote}</p><details><summary>Evidence details</summary><p>{f.message}</p>{f.exampleRows?.length > 0 && <div className="table-wrap"><table className="mini-table"><thead><tr><th>Line</th><th>Participant</th><th>Workshop</th><th>Pre</th><th>Post</th></tr></thead><tbody>{f.exampleRows.map((r, i) => <tr key={i}><td>{r.line}</td><td>{r.participantId}</td><td>{r.workshopId}</td><td>{r.pre ? 'Yes' : 'No'}</td><td>{r.post ? 'Yes' : 'No'}</td></tr>)}</tbody></table><small>Limited example rows, not the complete evidence register.</small></div>}</details></td><td>{f.required ?? '—'}</td><td>{f.observed ?? '—'}</td><td className={f.gap > 0 ? 'red-text' : ''}>{f.gap ?? '—'}</td><td><Badge value={f.state} /></td><td>{grant.followUps?.[f.ruleId] ? <><External client={client} url={grant.followUps[f.ruleId].url}>{grant.followUps[f.ruleId].issueKey}</External><small>{grant.followUps[f.ruleId].status}</small></> : f.state === 'gap' ? <Button disabled={busy} onClick={() => setFollow(f)} icon="plus">Create task</Button> : '—'}</td></tr>)}</tbody></table></div>
    </Card></> : <Card><Empty title={grant.stale ? 'New evidence check needed' : 'No current evidence check'} icon="check">A successful check will show required, observed and gap counts with source references.</Empty></Card>}
    <EvidenceLinks grant={grant} client={client} refresh={refresh} setGlobalBusy={setGlobalBusy} />
    <Disclaimer />
    {follow && <Modal title="Create corrective Jira task" onClose={close}><Notice tone="warning">Clause {follow.clause} has a gap of {follow.gap}. Commitra will create or reuse one real Jira task in the grant's project.</Notice><p>{follow.message}</p><p>The task helps resolve this evidence gap. Creating or closing it does not itself verify delivery.</p><ErrorBox error={error} /><div className="modal-actions"><Button onClick={close} disabled={busy}>Cancel</Button><Button variant="primary" disabled={busy || !run} onClick={create}>{busy ? 'Creating…' : 'Confirm & create task'}</Button></div></Modal>}
  </div>;
}
function EvidenceLinks({
  grant,
  client,
  refresh,
  setGlobalBusy
}) {
  const [rule, setRule] = useState(''),
    [page, setPage] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    [note, setNote] = useState('');
  const effective = grant.rules.some(r => r.id === rule) ? rule : grant.rules[0]?.id || '';
  const {
    confirm,
    dialog
  } = useConfirmation();
  async function link(ruleId, raw) {
    setBusy(true);
    setGlobalBusy(true);
    setNote('');
    setError(null);
    try {
      await client.call('linkEvidence', {
        issueKey: grant.issue.key,
        revision: grant.revision,
        ruleId,
        pageId: pageId(raw),
        confirmed: true
      });
      await refresh();
      setNote('Confluence reference saved. It remains subject to human evidence review.');
      setPage('');
      setConfirmed(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      setGlobalBusy(false);
    }
  }
  return <Card title="Supporting documents" subtitle="Link documents that help your team review specific commitments.">{dialog}
    {grant.rules.map(r => (grant.evidenceLinks?.[r.id] || []).map(ref => <div className="linked-row" key={r.id + '-' + ref.pageId}><div><small>Clause {r.clause}</small><External client={client} url={ref.url}>{ref.title}</External><small>Version {ref.version} | reviewed {ref.reviewedVersion}</small></div><Badge value={ref.needsReview ? 'warning' : 'neutral'}>{ref.needsReview ? 'Changed | review needed' : 'Referenced'}</Badge>{ref.needsReview && <Button disabled={busy || grant.sourceRef?.needsReview} onClick={() => confirm('Confirm document version?', 'Confirm only after reviewing the current Confluence page. This does not verify delivery.', () => link(r.id, ref.pageId))}>Confirm current version</Button>}</div>))}
    {!Object.values(grant.evidenceLinks || {}).flat().length && <p className="muted">No visible supporting document references yet.</p>}
    {grant.revision && <form onSubmit={e => {
      e.preventDefault();
      if (confirmed) link(effective, page);
    }}><div className="input-row"><Field label="Obligation"><select value={effective} disabled={busy} onChange={e => setRule(e.target.value)}>{grant.rules.map(r => <option key={r.id} value={r.id}>Clause {r.clause} | {label(r.kind)}</option>)}</select></Field><Field label="Confluence page ID or URL"><input required value={page} disabled={busy} onChange={e => {
            setPage(e.target.value);
            setConfirmed(false);
          }} placeholder="1234567" /></Field></div><div className="save-bar"><label className="check-label"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} /> I reviewed this document reference.</label><Button type="submit" icon="link" disabled={busy || !confirmed || !page.trim() || !effective || grant.sourceRef?.needsReview}>Link page</Button></div></form>}
    <ErrorBox error={error} />{note && <Notice tone="success">{note}</Notice>}
  </Card>;
}
