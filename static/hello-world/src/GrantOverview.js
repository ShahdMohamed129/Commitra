import React,{useState,useCallback} from 'react';
import {AgentButton,Badge,Button,Card,Empty,ErrorBox,External,Field,Icon,Modal,Notice,Disclaimer} from './ui';
import {currentRun,formatDate,label,pageId} from './api';
import {GrantIntelligence} from './Insights';

const titleFor=r=>({unique_people:'Reach distinct participants',workshops:'Deliver workshops',paired_assessments:'Document assessments',unsupported:'Review funding commitment'}[r.kind]||'Funding commitment');
const targetFor=r=>r.kind==='unsupported'?'Human review':r.minimum==null&&r.kind==='paired_assessments'?'Every participant':r.minimum??'-';

export default function GrantOverview({grant,client,onView,refresh,setGlobalBusy,focus=false}){
  const run=currentRun(grant);
  const counts={total:grant.rules.length,supported:0,gap:0,review:0,unchecked:0};
  const findings=new Map((run?.findings||[]).map(f=>[f.ruleId,f]));
  const items=grant.rules.map(r=>{const f=findings.get(r.id);const state=!r.confirmed||r.kind==='unsupported'?'review':f?.state||'unchecked';counts[state]++;return {r,f,state}});
  const [selected,setSelected]=useState(null),[task,setTask]=useState(null),[link,setLink]=useState(null),[page,setPage]=useState(''),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
  const cancelTask=useCallback(()=>setTask(null),[]),cancelLink=useCallback(()=>setLink(null),[]);
  async function perform(fn){setBusy(true);setGlobalBusy(true);setError(null);setNote('');try{await fn()}catch(e){setError(e)}finally{setBusy(false);setGlobalBusy(false)}}
  function startLink(item){setPage('');setConfirmed(false);setLink(item);setError(null)}
  async function createTask(){await perform(async()=>{const result=await client.call('createFollowUp',{issueKey:grant.issue.key,runId:run.runId,ruleId:task.r.id,confirmed:true});setTask(null);await refresh();setNote((result.reused?'Corrective task already exists: ':'Corrective task created: ')+result.issueKey)})}
  async function linkDoc(){await perform(async()=>{await client.call('linkEvidence',{issueKey:grant.issue.key,revision:grant.revision,ruleId:link.r.id,pageId:pageId(page),confirmed:true});setLink(null);await refresh();setNote('Supporting document linked. Review it as evidence, not proof of delivery.')})}
  const m=grant.monitoring;
  const action=grant.sourceRef?.needsReview?{title:'Your funding agreement has changed',description:'Review the current agreement and its commitments before relying on any previous checks.',button:'Review changes',view:'agreement',tone:'warning'}:!grant.revision?{title:'Start with your funding agreement',description:'Import an agreement to identify the commitments this grant must deliver.',button:'Add agreement',view:'agreement',tone:'info'}:!run?{title:'Verify the evidence for this grant',description:'Upload the latest cumulative register to check approved commitments.',button:'Check evidence',view:'evidence',tone:'info'}:counts.gap?{title:'This grant has evidence gaps',description:counts.gap+' '+(counts.gap===1?'commitment needs':'commitments need')+' more supporting evidence. Review each finding and create corrective work as needed.',button:'Recheck evidence',view:'evidence',tone:'warning'}:counts.review?{title:'Some commitments require human review',description:'Automated checks cannot establish evidence coverage for all requirements.',button:'Review commitments',view:'agreement',tone:'info'}:{title:'All counting targets have supporting evidence',description:'Review timing, supporting documents and any remaining monitoring alerts before reporting.',button:'Check evidence',view:'evidence',tone:'success'};
  return <div className="stack">
    {!focus&&<><div className={'next-step '+action.tone}><div className="next-icon"><Icon name={action.tone==='success'?'check':action.tone==='warning'?'alert':'file'} size={25}/></div><div><h2>{action.title}</h2><p>{action.description}</p></div><Button variant="primary" icon="arrow" onClick={()=>onView(action.view)}>{action.button}</Button></div>
    <GrantIntelligence grant={grant} client={client} onView={onView}/></>}
    <Card title="Your commitments" subtitle={run?'Last evidence check: '+formatDate(run.checkedAt):'No current evidence check'} action={<div className="actions"><Button icon="file" onClick={()=>onView('agreement')}>Review agreement</Button><Button variant="primary" icon="check" onClick={()=>onView('evidence')}>Check evidence</Button></div>}>
      <ErrorBox error={error}/>{note&&<Notice tone="success">{note}</Notice>}
      {!items.length&&<Empty title="No commitments yet" action={<Button variant="primary" onClick={()=>onView('agreement')}>Add agreement</Button>}>Import and review your funding agreement to get started.</Empty>}
      <div className="commitment-timeline">{items.map(item=>{
        const {r,f,state}=item,follow=grant.followUps?.[r.id],refs=grant.evidenceLinks?.[r.id]||[],alerts=(m?.alerts||[]).filter(a=>a.ruleId===r.id);
        const expanded=selected===r.id;
        return <article key={r.id} className={'commitment-item '+state}>
          <div className="commitment-main"><span className={'commitment-symbol '+state}><Icon name={state==='supported'?'check':state==='gap'?'alert':state==='review'?'file':'clock'} size={20}/></span>
          <div className="commitment-info"><small>Clause {r.clause}</small><h3>{titleFor(r)}</h3><p>{r.quote}</p></div>
          <div className="commitment-progress"><small>{f?.required!=null?'Evidence coverage':'Target'}</small><strong>{f?.observed!=null?f.observed+' / '+f.required:targetFor(r)}</strong>{f?.gap>0&&<span className="red-text">{f.gap} missing from register</span>}</div>
          <div><small>Deadline</small><strong className="due-label">{r.due||'Not specified'}</strong><Badge value={state}/></div>
          <Button variant="quiet" onClick={()=>setSelected(expanded?null:r.id)} aria-expanded={expanded}>{expanded?'Hide details':'View details'}</Button></div>
          {state==='gap'&&!follow&&<div className="commitment-inline-action"><Button icon="plus" disabled={busy} onClick={()=>{setTask(item);setError(null)}}>Create corrective task</Button></div>}
          {follow&&<div className="commitment-inline-action"><External client={client} url={follow.url}>{follow.issueKey} - corrective task</External><Badge value="neutral">{follow.status||'Unknown'}</Badge></div>}
          {expanded&&<div className="commitment-detail">
            <div className="detail-grid">
              <section><h3>Original commitment</h3><blockquote className="source-quote">{r.quote}</blockquote>{r.sourcePages?.length>0&&<small>PDF page {r.sourcePages.join(', ')}</small>}{grant.sourceRef&&<External client={client} url={grant.sourceRef.url}>Open agreement in Confluence</External>}</section>
              <section><h3>Evidence finding</h3><p>{f?.message||(state==='review'?'Human review is needed for this commitment.':'Run a current evidence check to establish coverage.')}</p>{f?.exampleRows?.length>0&&<details><summary>View evidence examples</summary><div className="table-wrap"><table className="mini-table"><thead><tr><th>CSV line</th><th>Participant</th><th>Workshop</th><th>Pre</th><th>Post</th></tr></thead><tbody>{f.exampleRows.map((row,i)=><tr key={i}><td>{row.line}</td><td>{row.participantId}</td><td>{row.workshopId}</td><td>{row.pre?'Yes':'No'}</td><td>{row.post?'Yes':'No'}</td></tr>)}</tbody></table></div><small>Limited examples from the most recent current check.</small></details>}</section>
              <section><h3>Supporting documents</h3>{refs.length?refs.map(ref=><div className="linked-row" key={ref.pageId}><div><External client={client} url={ref.url}>{ref.title}</External><small>Version {ref.version}{ref.needsReview?' | Updated since review':''}</small></div>{ref.needsReview&&<Button variant="quiet" disabled={busy||grant.sourceRef?.needsReview} onClick={()=>{setLink(item);setPage(ref.pageId);setConfirmed(false)}}>Review reference</Button>}</div>):<p>No linked evidence documents.</p>}<Button icon="link" disabled={busy||!grant.revision||grant.sourceRef?.needsReview} onClick={()=>startLink(item)}>Link supporting document</Button></section>
              <section><h3>Next actions</h3>{alerts.length?alerts.map(a=><p className="risk-preview" key={a.id}>{a.message}</p>):<p>No active alerts for this commitment.</p>}<AgentButton client={client} prompt={'Explain the current evidence finding and recommended next actions for clause '+r.clause+' of grant '+grant.issue.key+'. Use the saved Commitra evidence action; do not invent evidence.'} children={state==='gap'?'Explain this gap':'Ask about commitment'}/></section>
            </div>
          </div>}
        </article>
      })}</div>
    </Card>
    {!focus&&<><Card title="Deadlines & risk" subtitle="Current monitoring checks, including changes to linked work and agreements.">
      <div className="inline"><Badge value="critical">{m?.summary?.critical??0} critical</Badge><Badge value="warning">{m?.summary?.warning??0} warning</Badge><Badge value="info">{m?.summary?.info??0} info</Badge></div>
      {(m?.alerts||[]).slice(0,2).map(a=><p className="risk-preview" key={a.id}>{a.message}</p>)}
      <Button variant="quiet" onClick={()=>onView("monitoring")}>View all monitoring details</Button>
    </Card>
    <Card title="Connected work & documents" subtitle="Find related Jira tasks, blockers and Confluence pages to support your review." action={<Button icon="link" onClick={()=>onView("context")}>Explore connected context</Button>}>
    </Card></>}
    <Disclaimer/>
    {task&&<Modal title="Create corrective task" onClose={cancelTask}><p>Clause {task.r.clause} has a gap of {task.f.gap}. Create a real Jira task to review the missing evidence. Your team can assign it in Jira.</p><p>{task.f.message}</p><ErrorBox error={error}/><div className="modal-actions"><Button disabled={busy} onClick={cancelTask}>Cancel</Button><Button variant="primary" disabled={busy||!run} onClick={createTask}>{busy?'Creating...':'Confirm & create task'}</Button></div></Modal>}
    {link&&<Modal title="Link supporting document" onClose={cancelLink}><p>Connect a Confluence page to clause {link.r.clause}. The link is a supporting reference, not verification of delivery.</p><Field label="Confluence page link"><input value={page} onChange={e=>{setPage(e.target.value);setConfirmed(false)}} placeholder="Paste the document link"/></Field><label className="check-label"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I have reviewed this document reference.</label><ErrorBox error={error}/><div className="modal-actions"><Button disabled={busy} onClick={cancelLink}>Cancel</Button><Button variant="primary" disabled={!page.trim()||!confirmed||busy} onClick={linkDoc}>Link document</Button></div></Modal>}
  </div>
}
