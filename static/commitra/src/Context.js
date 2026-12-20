import React, { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, External, Icon, Metric, Notice, AgentButton, Disclaimer } from './ui';
import { formatDate } from './api';
import {DeadlineTimeline} from './Insights';
import ContextMap from './ContextMap';
export function Monitoring({
  grant,
  client,
  refresh, hideRefresh
}) {
  const m = grant.monitoring;
  return <div className="stack">
    <div className="metric-grid three"><Metric title="Critical alerts" value={m?.summary?.critical ?? '—'} tone="red" /><Metric title="Warnings" value={m?.summary?.warning ?? '—'} tone="amber" /><Metric title="Information" value={m?.summary?.info ?? '—'} /></div>
    <DeadlineTimeline grant={grant}/>
    <Card title="Continuous monitoring" subtitle={'Live evaluation: ' + formatDate(m?.evaluatedAt)} action={hideRefresh?null:<Button icon="refresh" onClick={refresh}>Refresh</Button>}>
      <div className="schedule-grid"><div><small>Last scheduled scan</small><strong>{formatDate(m?.lastScheduledAt)}</strong></div><div><small>Scheduled snapshot</small><Badge value={m?.scheduleCurrent ? 'supported' : 'warning'}>{m?.scheduleCurrent ? 'Current' : 'Not current / not yet run'}</Badge></div><div><small>Last Jira activity</small><strong>{formatDate(m?.lastJiraActivityAt)}</strong></div></div>
      {m?.scheduledSummary && <p className="muted">Scheduled snapshot: {m.scheduledSummary.critical} critical | {m.scheduledSummary.warning} warning | {m.scheduledSummary.info} info. Live alerts below may differ.</p>}
      <p className="muted">Scheduled risk checks evaluate saved evidence and watched activity. They do not reprocess new CSVs or certify delivery.</p>
      {m?.alerts?.length ? m.alerts.map(alert => <div className="alert-row" key={alert.id}><div className={'alert-icon ' + alert.severity}><Icon name="alert" /></div><div><div className="inline"><Badge value={alert.severity} /><strong>{alert.clause ? 'Clause ' + alert.clause + ' | ' : ''}{({SOURCE_CHANGED:'Agreement updated',OVERDUE_UNVERIFIED:'Overdue commitment',EVIDENCE_GAP:'Missing evidence',MANUAL_REVIEW:'Human review needed',JIRA_ACTIVITY:'Related work changed',DUE_SOON:'Deadline approaching',EVIDENCE_AGE:'Evidence may need rechecking',TIMELINESS_REVIEW:'Review delivery timing'}[alert.code]||'Review this alert')}</strong></div><p>{alert.message}</p><small>{alert.due ? 'Due ' + alert.due + ' | ' : ''}{alert.firstSeen ? 'First seen ' + formatDate(alert.firstSeen) : ''}</small></div></div>) : <Empty icon="shield" title={m ? 'No active monitoring alerts' : 'Monitoring unavailable'}>{m ? 'No risk alerts returned at the current evaluation.' : 'Refresh this grant to retrieve its latest monitoring state.'}</Empty>}
    </Card>
    <Card title="Corrective work" subtitle="Follow-up tasks remain tracked even after evidence is rechecked. Jira status does not constitute evidence of delivery.">
      {Object.entries(grant.followUps || {}).length ? Object.entries(grant.followUps).map(([id, follow]) => <div key={id} className="linked-row"><div><External client={client} url={follow.url}>{follow.issueKey}</External><small>Commitment: {grant.rules.find(r=>r.id===id)?.clause||'Earlier commitment'}</small></div><Badge value="neutral">{follow.status || 'Unknown'}</Badge></div>) : <Empty icon="check" title="No visible corrective tasks">Create a follow-up from a current evidence gap in the evidence tab.</Empty>}
    </Card>
    <Disclaimer />
  </div>;
}
export function Connections({
  grant,
  client
}) {
  const [graph, setGraph] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  async function load() {
    setBusy(true);
    setError(null);
    setGraph(null);
    try {
      setGraph(await client.call('getGraphContext', {
        issueKey: grant.issue.key
      }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  function group(title, section, pages = false) {
    return <Card title={title} subtitle={section.status === 'ok' ? section.items.length + ' returned' + (section.hasMore ? ' | more may exist' : '') : null}>
    {section.status === 'unavailable' ? <Notice tone="warning">Connected information could not be retrieved. This does not mean there are no related records. <details><summary>Technical details</summary>{section.code || 'Unavailable'}</details></Notice> : section.status === 'not_applicable' ? <Empty icon="link" title="Not applicable">No linked Confluence source for this grant.</Empty> : section.items.length ? section.items.map((x, i) => <div className="linked-row" key={x.key || x.pageId || i}><div><External client={client} url={x.url}>{pages ? x.title : x.key + (x.summary ? ' | ' + x.summary : '')}</External><small>{x.trackedRuleIds?.length ? 'Tracked obligations: ' + x.trackedRuleIds.map(id=>grant.rules.find(r=>r.id===id)?.clause||'Earlier commitment').join(', ') : 'Potential context | needs review'}{x.jiraLinkLabels?.length ? ' | ' + x.jiraLinkLabels.join(', ') : ''}</small></div><Badge value="neutral">{pages ? 'Reference' : x.status || 'Unknown status'}</Badge></div>) : <Empty icon="link" title="No records returned">Empty graph results may reflect indexing, permissions or missing links.</Empty>}
  </Card>;
  }
  return <div className="stack">
    <Card title="Teamwork Graph" subtitle="Discover connected Jira work and Confluence pages. A blocker is a discovered work item explicitly linked as “is blocked by”." action={<Button variant="primary" icon="refresh" disabled={busy} onClick={load}>{busy ? 'Querying graph…' : graph ? 'Refresh context' : 'Find related work'}</Button>}>
      <ErrorBox error={error} />{graph ? <Notice>{graph.provider} | Retrieved {formatDate(graph.evaluatedAt)}. Relationships are review context, not proof of delivery.</Notice> : <Empty icon="link" title="Explore connected context">Find related work, blockers and documents your team can access.</Empty>}
      {grant.sourceRef && <div className="linked-row"><div><small>Saved source agreement | Confluence REST</small><External client={client} url={grant.sourceRef.url}>{grant.sourceRef.title}</External><small>Version {grant.sourceRef.version} | reviewed {grant.sourceRef.reviewedVersion}</small></div><Badge value={grant.sourceRef.needsReview ? 'warning' : 'neutral'}>{grant.sourceRef.needsReview ? 'Needs review' : 'Referenced'}</Badge></div>}
    </Card>
    <ContextMap grant={grant} client={client} graph={graph}/>
    {graph && <>{group('Blockers', graph.blockers)}{group('Related Jira work', graph.relatedWork)}{group('Linked Confluence pages', graph.linkedPages, true)}<p className="muted">{graph.note}</p></>}
    <AgentButton client={client} prompt={'Explore the live Teamwork Graph context and blockers for ' + grant.issue.key + '. Distinguish related work, blockers and document references from verified evidence.'} children="Ask Rovo about context" />
  </div>;
}
