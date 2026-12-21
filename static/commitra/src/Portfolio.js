import React,{useState,useEffect,useRef} from 'react';
import {Badge,Button,Card,Coverage,Empty,ErrorBox,Field,Icon,Metric,Notice,Disclaimer} from './ui';
import {formatDate,label} from './api';
import {PortfolioInsights} from './Insights';
const initial={search:'',risk:'',state:'',source:''};
const sortOrder={critical:0,warning:1,info:2,none:3};
function mergeTotals(a,b){if(!a)return b;return Object.fromEntries(Object.keys(b).map(k=>[k,typeof b[k]==='number'?(a[k]||0)+b[k]:mergeTotals(a[k],b[k])]))}
export function nextAction(grant){
  if(grant.source.needsReview)return {title:'Funding agreement updated',detail:'Review the new version before verifying evidence.',label:'Review changes',tab:'agreement',tone:'critical'};
  if(grant.stale)return {title:'Evidence needs rechecking',detail:'The saved commitments have changed.',label:'Recheck evidence',tab:'evidence',tone:'warning'};
  if(grant.deadlines.overdueUnverified)return {title:grant.deadlines.overdueUnverified+' overdue unverified '+(grant.deadlines.overdueUnverified===1?'commitment':'commitments'),detail:'Resolve missing evidence and review timing.',label:'Review risk',tab:'overview',tone:'critical'};
  if(grant.coverage.gap)return {title:grant.coverage.gap+' '+(grant.coverage.gap===1?'evidence gap':'evidence gaps'),detail:'Review findings and create corrective work.',label:'Resolve gaps',tab:'overview',tone:'warning'};
  if(grant.coverage.unchecked)return {title:'Evidence not checked yet',detail:'Add your evidence register.',label:'Verify evidence',tab:'evidence',tone:'warning'};
  if(grant.coverage.review)return {title:'Manual review needed',detail:'Review obligations that need human judgement.',label:'Review commitments',tab:'overview',tone:'warning'};
  if(grant.deadlines.approaching)return {title:'Deadline approaching',detail:'Review upcoming commitments.',label:'Review deadline',tab:'overview',tone:'warning'};
  if(grant.highestRisk!=='none'&&grant.highestRisk!=='info')return {title:'Monitoring needs attention',detail:'Review current alerts.',label:'Review alerts',tab:'monitoring',tone:grant.highestRisk};
  if(grant.highestRisk==='info')return {title:'Review timing or recent activity',detail:'Evidence coverage does not establish timely delivery.',label:'Review updates',tab:'monitoring',tone:'info'};
  return null;
}
export default function Portfolio({client,onOpen,section,onNavigate,onNew,onSample}){
  const [filters,setFilters]=useState(initial),[batch,setBatch]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(null);
  const seq=useRef(0);
  async function load(f=filters,cursor=null){
    const id=++seq.current;setBusy(true);setError(null);if(!cursor)setBatch(null);
    try{const r=await client.call('listPortfolio',{...f,...(cursor?{cursor}:{})});if(id!==seq.current)return;setBatch(p=>cursor&&p?{...r,items:[...p.items,...r.items],summary:mergeTotals(p.summary,r.summary),visibleSummary:mergeTotals(p.visibleSummary,r.visibleSummary)}:r)}
    catch(e){if(id===seq.current)setError(e)}finally{if(id===seq.current)setBusy(false)}
  }
  useEffect(()=>{load(initial);return()=>{seq.current++}},[]);
  const totals=batch?.summary,c=totals?.coverage;
  const items=[...(batch?.items||[])].sort((a,b)=>(sortOrder[a.highestRisk]??4)-(sortOrder[b.highestRisk]??4)||String(a.deadlines?.earliestOpenDue||'9999').localeCompare(String(b.deadlines?.earliestOpenDue||'9999')));
  const attention=items.map(g=>({grant:g,action:nextAction(g)})).filter(x=>x.action);
  const update=(k,v)=>setFilters(p=>({...p,[k]:v}));
  const dashboard=section==="dashboard", showAttention=section!=="grants", showGrants=section==="grants";
  const emptyPortfolio=dashboard&&!busy&&!error&&batch&&!batch.hasMore&&totals?.grants===0;
  if(emptyPortfolio)return <>
    <div className="page-heading"><div><h1>Check your first grant</h1><p>Turn funding commitments into evidence checks and corrective Jira work.</p></div></div>
    <div className="first-grant-grid">
      <Card title="Try a fictional grant" subtitle="Explore the workflow in a few minutes">
        <div className="sample-preview"><Icon name="file" size={26}/><div><strong>Community Education Grant</strong><small>500 participants · 25 workshops · paired assessments</small></div></div>
        <p>Review the sample agreement, then compare 500 attendance rows with the actual number of distinct participants. See what evidence is missing.</p>
        <Button variant="primary" icon="arrow" onClick={onSample}>Try a sample grant</Button>
        <small className="muted">Creates a Jira issue in a project you choose. Uses fictional data.</small>
      </Card>
      <Card title="Use your own grant" subtitle="Start with a real funding agreement">
        <p>Paste agreement text, upload a PDF, or connect a Confluence page. Extract and review commitments before uploading attendance evidence.</p>
        <Button icon="plus" onClick={onNew}>Add your first grant</Button>
      </Card>
    </div><Disclaimer/>
  </>;
  return <>
    <div className="page-heading action-hero"><div><h1>{dashboard?"Accountability workspace":showGrants?"All grants":"Needs your attention"}</h1><p>{dashboard?"Know what needs attention, what you can prove, and what comes next.":showGrants?"Find and manage your funding commitments.":"Resolve the most important actions across your grants."}</p></div>{showGrants&&<Button icon="refresh" onClick={()=>load()} disabled={busy}>Refresh</Button>}</div>
    {dashboard&&<div className="metric-grid">
      <Metric title="Grants" value={totals?.grants??'-'} detail="Accessible funding projects"/>
      <Metric title="Commitments supported" value={c?c.supported+'/'+c.total:'-'} detail="Evidence register coverage" tone={c?.gap?'amber':c?.total>0&&c.supported===c.total?'green':''}/>
      <Metric title="Grants at risk" value={totals?.grantsAtRisk??'-'} detail="Require attention" tone="amber"/>
      <Metric title="Overdue & unverified" value={totals?.overdueUnverified??'-'} detail={totals?totals.approaching+' approaching within 7 days':'Upcoming deadlines'} tone="red"/>
    </div>}
    {dashboard&&<PortfolioInsights batch={batch} items={items} onOpen={onOpen}/>}
    {showAttention&&<Card className="attention-card" title={dashboard?"Needs your attention":null} subtitle="Start with the most important open action for each grant." action={<Button variant="quiet" icon="refresh" disabled={busy} onClick={()=>load()}>Refresh</Button>}>
      {busy&&!batch?<div className="loading">Checking grants...</div>:attention.length?attention.map(({grant:g,action:a})=><div className="attention-row" key={g.issue.key}><span className={'attention-indicator '+a.tone}><Icon name={a.tone==='critical'?'alert':'clock'} size={20}/></span><div className="attention-content"><strong>{a.title}</strong><span>{g.issue.summary} <small>({g.issue.key})</small></span><small>{a.detail}</small></div><Button variant={a.tone==='critical'?'primary':'secondary'} icon="arrow" onClick={()=>onOpen(g.issue.key,a.tab)}>{a.label}</Button></div>):!error?<Empty icon="check" title={batch?.hasMore?'No actions in the loaded batch':'No urgent actions in these grants'}>{batch?.hasMore?'Load more grants to continue checking.':'Your current portfolio has no open actions of this type.'}</Empty>:null}
      <ErrorBox error={error}/>{batch?.hasMore&&<><Notice tone="warning">Showing the current batch only. Load more grants to find additional actions.</Notice><div className="table-footer"><Button disabled={busy} onClick={()=>load(batch.filters||filters,batch.nextCursor)}>{busy?"Loading...":"Load more actions"}</Button></div></>}
    </Card>}
    {dashboard&&<div className="dashboard-detail"><PortfolioInsights batch={batch} items={items} onOpen={onOpen} view="details"/></div>}
    {dashboard&&<div className="dashboard-shortcut"><Button icon="arrow" onClick={()=>onNavigate("grants")}>View all grants</Button></div>}
    {showGrants&&<Card title="Your grants" subtitle={batch?'Updated '+formatDate(batch.evaluatedAt):'Manage your funding commitments.'}>
      <details className="filters-panel"><summary>Filter and search grants</summary><form className="filters" onSubmit={e=>{e.preventDefault();load()}}>
        <Field label="Search"><input maxLength={120} value={filters.search} onChange={e=>update('search',e.target.value)} placeholder="Grant name, owner or Jira key"/></Field>
        <Field label="Source"><select value={filters.source} onChange={e=>update('source',e.target.value)}><option value="">All sources</option>{['manual','pdf','confluence'].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></Field>
        <Field label="Risk"><select value={filters.risk} onChange={e=>update('risk',e.target.value)}><option value="">Any risk</option>{['critical','warning','info','none'].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></Field>
        <Field label="Evidence state"><select value={filters.state} onChange={e=>update('state',e.target.value)}><option value="">Any state</option>{['stale','pending','gaps','review','supported'].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></Field>
        <Button type="submit" disabled={busy}>Apply</Button><Button variant="quiet" type="button" disabled={busy} onClick={()=>{setFilters(initial);load(initial)}}>Clear</Button>
      </form></details>
      <ErrorBox error={error}/>
      {busy&&!batch?<div className="loading">Loading grants...</div>:items.length?<div className="table-wrap"><table><thead><tr><th>Grant</th><th>Evidence coverage</th><th>Risk</th><th>Next open deadline</th><th/></tr></thead><tbody>{items.map(g=><tr key={g.issue.key}><td><button className="grant-link" onClick={()=>onOpen(g.issue.key)}><span>{g.issue.summary}</span><small>{g.issue.key} | {label(g.source.type)}{g.issue.assignee?' | '+g.issue.assignee:''}</small></button></td><td><Coverage coverage={g.coverage}/><Badge value={g.state}/></td><td><Badge value={g.highestRisk}/></td><td>{g.deadlines.earliestOpenDue||'-'}</td><td><Button variant="quiet" icon="arrow" onClick={()=>onOpen(g.issue.key)}>Open</Button></td></tr>)}</tbody></table></div>:!error&&<Empty title="No matching grants" action={<Button variant="primary" icon="plus" onClick={onNew}>Add your first grant</Button>}>Start by importing a funding agreement.</Empty>}
      {batch?.hasMore&&<div className="table-footer"><Button disabled={busy} onClick={()=>load(batch.filters||filters,batch.nextCursor)}>{busy?'Loading...':'Load more grants'}</Button></div>}
    </Card>}
    <Disclaimer/>
  </>;
}
