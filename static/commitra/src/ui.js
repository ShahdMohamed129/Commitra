import React, { useEffect, useRef, useState } from 'react';
import { label, message } from './api';
export function Icon({
  name,
  size = 18
}) {
  const paths = {
    list: 'M4 6h2 M9 6h11 M4 12h2 M9 12h11 M4 18h2 M9 18h11',
    report: 'M5 3h14v18H5z M8 17v-4 M12 17V9 M16 17V6',
    folder: 'M3 5h7l2 2h9v13H3z',
    menu: 'M4 6h16 M4 12h16 M4 18h16',
    grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    file: 'M6 3h8l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h6',
    check: 'm5 12 4 4L19 6',
    alert: 'M12 3 2 21h20z M12 9v5 M12 17v.1',
    link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
    spark: 'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
    refresh: 'M20 7v5h-5 M20 12a8 8 0 1 0-2 6',
    plus: 'M12 5v14 M5 12h14',
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    back: 'M19 12H5m6-6-6 6 6 6',
    shield: 'M12 2 3 6v6c0 5 4 8 9 10 5-2 9-5 9-10V6z M8 12l3 3 5-6',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18z M12 7v5l3 2',
    close: 'm6 6 12 12M18 6 6 18',
    external: 'M13 3h8v8 M21 3l-11 11 M10 5H4v15h15v-6'
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name] || paths.file} /></svg>;
}
export function Button({
  children,
  icon,
  variant = 'secondary',
  className = '',
  ...props
}) {
  return <button className={'btn ' + variant + ' ' + className} {...props}>{icon && <Icon name={icon} />} {children}</button>;
}
export function Badge({
  value,
  children
}) {
  return <span className={'badge badge-' + (value || 'neutral')}>{children || label(value)}</span>;
}
export function Card({
  title,
  subtitle,
  action,
  children,
  className = ''
}) {
  return <section className={'card ' + className}>{(title || action) && <header className="card-head"><div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>{action}</header>}{children}</section>;
}
export function Notice({
  tone = 'info',
  children
}) {
  return <div className={'notice ' + tone} role={tone === 'error' ? 'alert' : 'status'}><Icon name={tone === 'success' ? 'check' : tone === 'error' || tone === 'warning' ? 'alert' : 'shield'} /><div>{children}</div></div>;
}
export function ErrorBox({
  error
}) {
  return error ? <Notice tone="error">{message(error)}{error.code && <details className="error-code"><summary>Technical details</summary>{error.code}</details>}</Notice> : null;
}
export function Empty({
  icon = 'file',
  title,
  children,
  action
}) {
  return <div className="empty"><div className="empty-icon"><Icon name={icon} size={24} /></div><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}
export function Metric({
  title,
  value,
  detail,
  tone = ''
}) {
  return <div className={'metric ' + tone}><span>{title}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>;
}
export function External({
  client,
  url,
  children
}) {
  const [error, setError] = useState(null);
  return <><button className="text-link" disabled={!url} onClick={() => Promise.resolve().then(() => client.open(url)).catch(setError)}>{children}<Icon name="external" size={13} /></button><ErrorBox error={error} /></>;
}
export function AgentButton({
  client,
  prompt,
  children = 'Ask Commitra AI',
  disabled = false
}) {
  const [error, setError] = useState(null),
    [busy, setBusy] = useState(false);
  async function launch() {
    setBusy(true);
    setError(null);
    try {
      await client.agent(prompt);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return <div className="agent-control"><Button variant="ai" icon="spark" disabled={busy || disabled} onClick={launch}>{busy ? 'Opening Rovo…' : children}</Button>{error && <div className="agent-fallback"><ErrorBox error={error} /><p>Open Ask Rovo, select Commitra Accountability and copy this prompt.</p><textarea readOnly value={prompt} rows={4} onFocus={e => e.target.select()} /></div>}</div>;
}
export function Modal({
  title,
  children,
  onClose
}) {
  const ref = useRef(null); const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const prior = document.activeElement;
    ref.current?.focus();
    function key(e) {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab') {
        const nodes = ref.current?.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]');
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      prior?.focus();
    };
  }, []);
  return <div className="modal-backdrop"><section role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} className="modal"><header className="card-head"><h2>{title}</h2><Button icon="close" aria-label="Close" onClick={onClose} /></header>{children}</section></div>;
}
export function Field({
  label,
  children,
  hint
}) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function Coverage({
  coverage = {}
}) {
  const {
    total = 0,
    supported = 0,
    gap = 0,
    review = 0,
    unchecked = 0
  } = coverage;
  return <div className="coverage"><div className="coverage-bar" role="img" aria-label={supported + ' supported, ' + gap + ' gaps, ' + review + ' manual review, ' + unchecked + ' unchecked'}>{[[supported, 'supported'], [gap, 'gap'], [review, 'review'], [unchecked, 'unchecked']].map(([n, k]) => n > 0 && <span key={k} className={'segment ' + k} style={{
        flexGrow: n
      }} />)}</div><small>{supported}/{total} supported</small></div>;
}
export const Disclaimer = () => <p className="disclaimer"><Icon name="shield" size={15} /> Evidence coverage is not a legal or financial compliance determination. Verify real-world delivery and timeliness with a human reviewer.</p>;
export function useConfirmation() {
  const [pending, setPending] = useState(null);
  const cancel = React.useCallback(() => setPending(null), []);
  function confirm(title, description, action) {
    setPending({
      title,
      description,
      action
    });
  }
  const dialog = pending ? <Modal title={pending.title} onClose={cancel}><div>{pending.description}</div><div className="modal-actions"><Button onClick={cancel}>Cancel</Button><Button variant="primary" onClick={() => {
        const action = pending.action;
        cancel();
        action();
      }}>Confirm</Button></div></Modal> : null;
  return {
    confirm,
    dialog
  };
}
