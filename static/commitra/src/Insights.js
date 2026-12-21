import React from 'react';
import {Badge,Button,Card,Empty,External,Icon,Metric,Notice} from './ui';
import {currentRun,formatDate,label} from './api';

export const coverageParts=[['supported','Supported','#168465'],['gap','Evidence gaps','#e5a13f'],['review','Human review','#8b79ce'],['unchecked','Unchecked','#cbd4e1']];
export const riskParts=[['critical','Critical','#c23951'],['warning','Warning','#d68b24'],['info','Information','#6a7aaf'],['none','No alerts','#a2b3c6']];
export const percent=(a,b)=>b>0?Math.round(a/b*100):0;
export function grantCoverage(grant){
 const findings=new Map((currentRun(grant)?.findings||[]).map(f=>[f.ruleId,f]));
 const coverage={total:grant.rules.length,supported:0,gap:0,review:0,unchecked:0};
 for(const r of grant.rules){const f=findings.get(r.id);const state=!r.confirmed||r.kind==='unsupported'?'review':f?.state||'unchecked';coverage[state]++;}
 return coverage;
}
function SegmentBar({parts,values,total}){
 return <div className="insight-segment-bar" role="img" aria-label={parts.map(([k,t])=>t+': '+(values[k]||0)).join(', ')}>{total>0&&parts.map(([k,t,color])=>values[k]>0&&<span key={k} title={t+': '+values[k]} style={{width:(values[k]/total*100)+'%',background:color}}/>)}</div>;
}
export function CoverageChart({coverage}){
 const total=coverage.total||0;
 let cursor=0;
 const stops=total?coverageParts.filter(([k])=>coverage[k]>0).map(([k,,color])=>{const begin=cursor;cursor+=coverage[k]/total*100;return color+' '+begin+'% '+cursor+'%'}).join(', '):'';
 return <div className="coverage-chart"><div className="coverage-donut" role="img" aria-label={coverage.supported+' of '+total+' commitments supported'} style={{background:stops?'conic-gradient('+stops+')':'#e6eaf2'}}><div><strong>{total?percent(coverage.supported,total)+'%':'-'}</strong><small>{coverage.supported}/{total} supported</small></div></div><div className="chart-legend">{coverageParts.map(([k,t,color])=><div key={k}><span className="legend-dot" style={{background:color}}/><span>{t}</span><strong>{coverage[k]||0}</strong></div>)}</div></div>;
}
function Distribution({parts,values,total}){return <div className="distribution-list">{parts.map(([k,t,color])=><div key={k}><div className="distribution-label"><span>{t}</span><strong>{values[k]||0}</strong></div><div className="distribution-track"><span style={{width:Math.min(100,percent(values[k]||0,total))+'%',background:color}}/></div></div>)}</div>}
export function PortfolioInsights({batch,items,onOpen,view="summary"}){
 if(!batch)return null;
 const summary=batch.summary,risk={critical:0,warning:0,info:0,none:0};
 for(const g of items)risk[g.highestRisk]=(risk[g.highestRisk]||0)+1;
 const deadline=items.filter(g=>g.deadlines.earliestOpenDue).sort((a,b)=>a.deadlines.earliestOpenDue.localeCompare(b.deadlines.earliestOpenDue));
 return <div className="insights-stack">
  {view==="summary"&&batch.hasMore&&<Notice>Portfolio analytics summarize loaded grants only. Load more actions to include additional grants.</Notice>}
  {view==="summary"&&<div className="insights-grid three-cards">
    <Card title="Evidence coverage" subtitle="Across current commitments"><CoverageChart coverage={summary.coverage}/></Card>
    <Card title="Risk distribution" subtitle="Highest current severity per grant"><Distribution parts={riskParts} values={risk} total={items.length}/></Card>
    <Card title="Agreement sources" subtitle="Where funding commitments originate"><Distribution parts={[["confluence","Confluence",'#3985e2'],["pdf","PDF documents",'#ba6a85'],["manual","Agreement text",'#8b79ce']]} values={summary.bySource} total={summary.grants}/><div className="insight-mini-footer"><Icon name="link" size={16}/> {summary.bySource.confluence} live linked agreement{summary.bySource.confluence===1?'':'s'}</div></Card>
  </div>}
  {view==="details"&&<div className="insights-grid two-cards">
    <Card title="Grant performance" subtitle="Compare current evidence coverage by grant">{items.length?items.slice(0,8).map(g=><div className="comparison-row" key={g.issue.key}><button className="comparison-name" onClick={()=>onOpen(g.issue.key)}>{g.issue.summary}<small>{g.issue.key}</small></button><div><SegmentBar parts={coverageParts} values={g.coverage} total={g.coverage.total}/><small>{g.coverage.supported}/{g.coverage.total} supported</small></div><Badge value={g.state}/></div>):<Empty title="No grants yet"/>}{items.length>8&&<small>First 8 grants. Open All grants for the full loaded portfolio.</small>}</Card>
    <Card title="Deadline watch" subtitle="Earliest open deadline per grant"><div className="deadline-summary"><div><strong className="red-text">{summary.overdueUnverified}</strong><small>Overdue & unverified</small></div><div><strong>{summary.approaching}</strong><small>Due within 7 days</small></div></div>{deadline.length?deadline.slice(0,5).map(g=><div className="deadline-watch-row" key={g.issue.key}><span className={'deadline-date '+(g.deadlines.overdueUnverified?'late':'')}>{g.deadlines.earliestOpenDue}</span><button className="comparison-name" onClick={()=>onOpen(g.issue.key,'monitoring')}>{g.issue.summary}<small>{g.deadlines.overdueUnverified?g.deadlines.overdueUnverified+' overdue':g.deadlines.approaching?g.deadlines.approaching+' approaching':'Open commitment'}</small></button></div>):<Empty icon="clock" title="No open dated commitments"/>}{deadline.length>5&&<small>Showing 5 earliest grant deadlines.</small>}</Card>
  </div>}
 </div>;
}
export function AgreementSnapshot({grant,client,onReview}){
 const c=grant.sourceRef,p=grant.pdfRef;
 return <Card title="Agreement provenance" subtitle="Reviewed source of the commitments" action={onReview&&<Button variant="quiet" icon="file" onClick={onReview}>Open agreement</Button>}>
  <div className="source-identity"><span className={'source-icon '+(c?'confluence':p?'pdf':'text')}><Icon name={c?'link':'file'} size={24}/></span><div><strong>{c?c.title:p?p.fileName:grant.sourceText?'Pasted agreement':'No agreement saved'}</strong><small>{c?'Confluence | Live page':p?'Text PDF | Imported snapshot':'Agreement text'}</small></div></div>
  {c?<><div className="version-pair"><div><small>Reviewed version</small><strong>v{c.reviewedVersion}</strong></div><Icon name="arrow"/><div><small>Current version</small><strong>v{c.version}</strong></div><Badge value={c.needsReview?'warning':'supported'}>{c.needsReview?'Review needed':'Matches review'}</Badge></div><External client={client} url={c.url}>View original Confluence page</External></>:p?<div className="version-pair"><div><small>Document pages</small><strong>{p.pageCount}</strong></div><div><small>Commitments with page citations</small><strong>{grant.rules.filter(r=>r.sourcePages?.length).length}</strong></div></div>:null}
  <div className="insight-mini-footer"><Icon name="check" size={16}/> {grant.rules.filter(r=>r.confirmed).length} confirmed commitment{grant.rules.filter(r=>r.confirmed).length===1?'':'s'} of {grant.rules.length}</div>
 </Card>;
}
export function GrantIntelligence({grant,client,onView}){
 const c=grantCoverage(grant),run=currentRun(grant),refs=Object.values(grant.evidenceLinks||{}).flat(),tasks=Object.values(grant.followUps||{});
 return <div className="insights-stack">
  <div className="insights-grid two-cards"><Card title="Reporting readiness" subtitle="Current evidence coverage, not a compliance determination" action={<Button variant="quiet" icon="arrow" onClick={()=>onView('report')}>View report</Button>}><CoverageChart coverage={c}/><div className="insight-mini-footer"><Icon name="clock" size={16}/> {run?'Evidence checked '+formatDate(run.checkedAt):'No current evidence check'}</div></Card><AgreementSnapshot grant={grant} client={client} onReview={()=>onView('agreement')}/></div>
  <div className="grant-intelligence-links"><button onClick={()=>onView('evidence')}><Icon name="check" size={22}/><strong>{run?run.counts.uniqueParticipants:'-'}</strong><span>Distinct participants</span><small>Evidence analysis</small></button><button onClick={()=>onView('monitoring')}><Icon name="alert" size={22}/><strong>{grant.monitoring?grant.monitoring.summary.critical+grant.monitoring.summary.warning:'-'}</strong><span>Critical / warning alerts</span><small>Risk center</small></button><button onClick={()=>onView('context')}><Icon name="link" size={22}/><strong>{refs.length}</strong><span>Supporting references</span><small>Connected documents</small></button><button onClick={()=>onView('monitoring')}><Icon name="folder" size={22}/><strong>{tasks.length}</strong><span>Corrective Jira tasks</span><small>Follow-up work</small></button></div>
 </div>;
}
export function EvidenceInsights({run,rules=[],followUps={},onTask}){
 const c=run.counts,assessmentTotal=c.uniqueParticipants;
 const byId=new Map(rules.map(r=>[r.id,r]));
 const gaps=run.findings.filter(f=>f.state==='gap'&&f.gap>0);
 const kindFindings=kind=>run.findings.filter(f=>byId.get(f.ruleId)?.kind===kind);
 const metricTone=kind=>{const findings=kindFindings(kind);return findings.some(f=>f.state==='gap')?'amber':findings.length&&findings.every(f=>f.state==='supported')?'green':''};
 const taskGap=gaps.find(f=>!followUps[f.ruleId]);
 const unit=(f)=>({unique_people:'distinct participants',workshops:'workshops',paired_assessments:'complete assessment pairs'}[byId.get(f.ruleId)?.kind]||'units');
 return <div className="insights-stack evidence-insights">
  {gaps.length>0&&<section className="evidence-gap-summary" aria-label="Current evidence gaps">
    <div><Badge value="warning">Action required</Badge><h2>{gaps.length===1?'1 commitment has an evidence gap':gaps.length+' commitments have evidence gaps'}</h2><ul>{gaps.map(f=><li key={f.ruleId}><strong>{f.gap} {unit(f)} missing</strong><span>Clause {f.clause} · {f.observed} of {f.required} documented</span></li>)}</ul></div>
    {taskGap&&onTask&&<Button variant="primary" icon="plus" onClick={()=>onTask(taskGap)}>Create corrective task</Button>}
  </section>}
  <Card title="Commitment targets vs. observed evidence" subtitle="Counts from the current register, not proof of real-world delivery"><div className="target-comparisons">{run.findings.map(f=>{const valid=f.observed!=null&&f.required!=null;const scale=Math.max(f.observed||0,f.required||0,1);return <div className="target-row" key={f.ruleId}><div className="target-description"><strong>Clause {f.clause}</strong><p>{f.quote}</p>{f.sourcePages?.length>0&&<small>PDF page {f.sourcePages.join(', ')}</small>}</div>{valid?<div className="target-bars"><div><small>Required</small><div className="distribution-track"><span style={{width:f.required/scale*100+'%',background:'#9ca9c3'}}/></div><strong>{f.required}</strong></div><div><small>Observed</small><div className="distribution-track"><span style={{width:f.observed/scale*100+'%',background:f.gap>0?'#e5a13f':'#168465'}}/></div><strong>{f.observed}</strong></div></div>:<p className="muted">Requires human review</p>}<div className="target-status"><Badge value={f.state}/>{f.gap>0&&<strong className="red-text">{f.gap} missing</strong>}</div></div>})}</div></Card>
  <Card title="Evidence analysis" subtitle={'Latest current verification | '+formatDate(run.checkedAt)}>
    <div className="insight-evidence-metrics"><Metric title="Attendance rows" value={c.rows}/><Metric title="Distinct participants" value={c.uniqueParticipants} tone={metricTone('unique_people')}/><Metric title="Distinct workshops" value={c.workshops} tone={metricTone('workshops')}/><Metric title="Assessment pairs" value={c.pairedAssessments} detail={'of '+assessmentTotal+' in register'} tone={c.missingAssessmentPairs?'amber':metricTone('paired_assessments')}/></div>
    <div className="insights-grid two-cards">
      <div className="analysis-panel"><div className="analysis-header"><div><h3>Attendance deduplication</h3><small>Repeated attendance is not additional reach</small></div><span className="analysis-icon"><Icon name="check"/></span></div><div className="analysis-equation"><div><strong>{c.rows}</strong><small>Attendance rows</small></div><span>-</span><div><strong className="red-text">{c.repeatRows}</strong><small>Repeat rows</small></div><span>=</span><div><strong>{c.uniqueParticipants}</strong><small>Unique people</small></div></div><SegmentBar parts={[["unique","Unique participants",'#168465'],["repeat","Repeat rows",'#e5a13f']]} values={{unique:c.uniqueParticipants,repeat:c.repeatRows}} total={c.rows}/><p>{c.repeatRows?c.repeatRows+' repeated participant rows were excluded from the distinct-participant count.':'No repeated participant rows in this register.'}</p></div>
      <div className="analysis-panel"><div className="analysis-header"><div><h3>Assessment completeness</h3><small>Both pre and post records for each participant</small></div><span className="analysis-icon"><Icon name="file"/></span></div><div className="assessment-value"><strong>{percent(c.pairedAssessments,assessmentTotal)}%</strong><span>{c.pairedAssessments} / {assessmentTotal} participants</span></div><SegmentBar parts={[["complete","Complete pairs",'#168465'],["missing","Missing pairs",'#e5a13f']]} values={{complete:c.pairedAssessments,missing:c.missingAssessmentPairs}} total={assessmentTotal}/><p>{c.missingAssessmentPairs} participant{c.missingAssessmentPairs===1?'':'s'} missing a complete assessment pair.</p></div>
    </div>
  </Card>
 </div>;
}
export function DeadlineTimeline({grant}){
 const run=currentRun(grant),findings=new Map((run?.findings||[]).map(f=>[f.ruleId,f]));
 const rules=grant.rules.filter(r=>r.due).sort((a,b)=>a.due.localeCompare(b.due));
 return <Card title="Commitment deadline timeline" subtitle="Dates from the reviewed agreement"><div className="deadline-timeline">{rules.length?rules.map(r=>{const f=findings.get(r.id);const alerts=(grant.monitoring?.alerts||[]).filter(a=>a.ruleId===r.id);const critical=alerts.some(a=>a.severity==='critical');const state=!r.confirmed||r.kind==='unsupported'?'review':f?.state||'unchecked';return <div className={'timeline-item '+(critical?'late':'')} key={r.id}><span className="timeline-marker"/><div className="timeline-date">{r.due}<small>Clause {r.clause}</small></div><div><strong>{label(r.kind)}</strong><p>{r.quote}</p></div><Badge value={critical?'critical':state}>{critical?'Action needed':label(state)}</Badge></div>}):<Empty icon="clock" title="No stated deadlines">No dates were entered in the reviewed commitments.</Empty>}</div></Card>;
}
