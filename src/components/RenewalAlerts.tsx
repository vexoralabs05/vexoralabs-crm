import { useEffect, useId, useRef, useState } from 'react'
import { Bell, ArrowUpRight, RefreshCw, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { calendarDay, businessDay, renewalCounts, RENEWAL_BUCKETS } from './renewalDates'
import type { RenewalRow } from './renewalDates'
import './renewal-alerts.css'

const hasShownToday = (key: string, today: string) => { try { return localStorage.getItem(key) === today } catch { return false } }
const rememberToday = (key: string, today: string) => { try { localStorage.setItem(key, today) } catch { /* browser storage may be disabled */ } }

export default function RenewalAlerts({ businessDate, onOpen, compact = false, dismissalKey = 'workspace' }: {
  businessDate?: string; onOpen?: () => void; compact?: boolean; dismissalKey?: string
}) {
  const today = businessDay(businessDate)
  const [rows, setRows] = useState<RenewalRow[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [open,setOpen] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const notificationId = useId()
  const seenKey = 'vexora-crm-renewals-seen:' + dismissalKey
  const shownDate = useRef('')
  useEffect(() => {
    let alive = true
    const load = async () => {
      setBusy(true); setError('')
      try {
        const result: RenewalRow[] = []
        for (let from = 0; ; from += 500) {
          const { data, error } = await supabase.from('subscriptions')
            .select('expiry_date,status').in('status', ['ACTIVE','EXPIRED'])
            .lte('expiry_date', calendarDay(today, 3)).order('id').range(from, from + 499)
          if (error) throw error
          result.push(...(data ?? []))
          if (!data || data.length < 500) break
        }
        if (alive) setRows(result)
      } catch (err) {
        if (alive) {
          setRows([])
          setError(err && typeof err === 'object' && 'message' in err ? String(err.message) : 'Unable to load renewal alerts')
        }
      } finally { if (alive) setBusy(false) }
    }
    void load()
    return () => { alive = false }
  }, [today, refresh, dismissalKey])
  const counts = renewalCounts(rows, today)
  const total = Object.values(counts).reduce((sum,count)=>sum+count,0)
  const dueSoon = counts.today + counts['1'] + counts['2'] + counts['3']
  useEffect(() => {
    // In-app reminder only; never send a customer notification.
    if (!compact || busy || error || !dueSoon || shownDate.current === seenKey+today || hasShownToday(seenKey,today)) return
    shownDate.current = seenKey+today
    rememberToday(seenKey,today)
    setOpen(true)
  }, [today, seenKey, dueSoon, busy, error, compact])
  useEffect(() => {
    if (!open || !compact) return
    const close = (event: PointerEvent) => { if (host.current && !host.current.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape) }
  }, [open, compact])
  const dismiss = () => { rememberToday(seenKey, today); setOpen(false); trigger.current?.focus() }
  const content = error ? <p className="error-text" role="alert">Unable to load renewal alerts: {error}</p> : busy ? <p className="muted" role="status">Loading renewal alerts…</p> :
    <><div className="renewal-counts">{RENEWAL_BUCKETS.map(({id,label})=><div key={id} className={'renewal-count renewal-count-'+id}><small>{label}</small><strong>{counts[id]}</strong></div>)}</div>
    {total === 0 && <p className="renewal-none">No active or expired subscriptions require renewal in this window.</p>}</>
  const refreshBtn = <button type="button" className="secondary-btn renewal-refresh" onClick={()=>setRefresh(value=>value+1)} disabled={busy}><RefreshCw size={14}/> Refresh</button>
  if (compact) return <div className="renewal-notification-host" ref={host}>
    <button ref={trigger} type="button" className="renewal-notification" onClick={()=>setOpen(value=>!value)} aria-expanded={open} aria-controls={notificationId} aria-haspopup="dialog"
      aria-label={error ? 'Renewal alerts unavailable; open notifications' : busy ? 'Loading renewal alerts' : `${total} VPN renewal alerts; open notifications`}
      title={error || (busy ? 'Loading renewal alerts…' : `${total} VPN renewal alerts`)}><Bell size={18}/>{!error && !busy && total > 0 && <span className="renewal-notification-count">{total > 99 ? '99+' : total}</span>}{error && <span className="renewal-notification-count" aria-hidden="true">!</span>}</button>
    {open && <div id={notificationId} role="dialog" aria-label="VPN renewal notifications" className="renewal-popover">
      <div className="renewal-popover-heading"><div><strong>VPN renewal alerts</strong><p>Upcoming expiry and overdue · Sri Lanka time</p></div><button type="button" className="renewal-popover-close" onClick={dismiss} aria-label="Dismiss today’s reminder"><X size={17}/></button></div>
      {content}
      <div className="renewal-popover-actions">{refreshBtn}{onOpen && <button type="button" className="primary-btn" onClick={()=>{dismiss();onOpen()}}>View subscriptions <ArrowUpRight size={14}/></button>}</div>
      <p className="renewal-none">In-app reminders only. No customer messages sent.</p>
    </div>}
  </div>
  return <section className="panel renewal-summary" aria-label="VPN renewal alerts">
    <div className="renewal-summary-head"><div><p className="eyebrow">VPN OPERATIONS</p><h2><Bell size={16}/> Renewal alerts</h2><p className="muted">Expiry dates use Sri Lanka time. No customer messages are sent.</p></div><div className="renewal-popover-actions">{refreshBtn}
    {onOpen && <button type="button" className="secondary-btn" onClick={onOpen}>View subscriptions <ArrowUpRight size={14}/></button>}</div></div>
    {content}
  </section>
}
