import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Download, Search, Users, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'

type Ledger = {
  id: string; order_id: string; customer_id: string | null; customer_name: string;
  email: string; phone: string | null; purchase_date: string; expiry_date: string | null;
}
type OrderLine = {
  id: string; order_id: string; item_name: string; sku_snapshot: string | null;
  price: { label: string; price_code: string; validity_days: number | null } | null;
  order: { order_date: string; status: string; customer: {
    name: string; email: string | null; phone: string | null
  } | null } | null;
}
type Plan = 'Monthly' | 'Lifetime' | 'Needs review'
type Status = 'Active' | 'Expiring Soon' | 'Expired' | 'Lifetime' | 'Needs review' | 'Cancelled' | 'Refunded'
type CanvaRecord = {
  id: string; orderId: string; name: string; email: string; phone: string;
  packageName: string; plan: Plan; purchaseDate: string | null;
  renewalDate: string | null; sourceDate: string | null; orderStatus: string | null;
  note: string;
}

const businessToday = (now: Date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const value = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  return value('year') + '-' + value('month') + '-' + value('day')
}
const dayNumber = (value: string | null): number | null => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value + 'T00:00:00.000Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date.getTime() / 86400000 : null
}
const validDate = (value: string | null | undefined): string | null =>
  value && dayNumber(value) !== null ? value : null
const displayDate = (value: string | null): string =>
  value && dayNumber(value) !== null
    ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00.000Z'))
    : '—'

const normal = (value: string) => value.toLowerCase().replace(/[_-]+/g, ' ')
const term = (value: string): Plan | null => {
  const text = normal(value)
  const lifetime = /\b(?:life\s*time|perpetual)\b/.test(text)
  const other = /\b(?:annual|annually|yearly|years?|weeks?|(?:[2-9]|[1-9]\d+)\s*months?)\b/.test(text) ||
    /\b(?:[1-9]|[12]\d|3[1-9]|[4-9]\d|\d{3,})\s*days?\b/.test(text)
  const monthly = /\b(?:monthly|month|30\s*days?)\b/.test(text)
  if ((lifetime && (monthly || other)) || (monthly && other)) return 'Needs review'
  if (lifetime) return 'Lifetime'
  if (other) return 'Needs review'
  if (monthly) return 'Monthly'
  return null
}
// Order item names/SKUs are immutable sales snapshots. The price catalogue is secondary.
const classify = (line: OrderLine, ledger: Ledger | undefined): Plan => {
  const original = term(line.item_name + ' ' + (line.sku_snapshot ?? ''))
  if (original) return original
  const metadata = term((line.price?.label ?? '') + ' ' + (line.price?.price_code ?? ''))
  if (metadata) return metadata
  if (line.price?.validity_days === 30) return 'Monthly'
  if (line.price?.validity_days != null && line.price.validity_days !== 30) return 'Needs review'
  // The existing Canva renewal ledger explicitly represents the 30-day workflow.
  // Its recorded date is retained rather than calculated from the purchase date.
  return ledger ? 'Monthly' : 'Needs review'
}
const assemble = (ledgers: Ledger[], lines: OrderLine[]): CanvaRecord[] => {
  const byOrder = new Map(ledgers.map(row => [row.order_id, row]))
  const matchedOrders = new Set<string>()
  const records: CanvaRecord[] = lines.map(line => {
    const ledger = byOrder.get(line.order_id)
    matchedOrders.add(line.order_id)
    const plan = classify(line, ledger)
    const sourceDate = validDate(ledger?.expiry_date)
    const customer = line.order?.customer
    return {
      id: 'item-' + line.id, orderId: line.order_id,
      name: ledger?.customer_name || customer?.name || 'Customer details unavailable',
      email: ledger?.email || customer?.email || '', phone: ledger?.phone || customer?.phone || '',
      packageName: line.item_name || line.sku_snapshot || 'Canva', plan,
      purchaseDate: validDate(line.order?.order_date) ?? validDate(ledger?.purchase_date),
      // A lifetime sale is recorded by the order, not the generic +30 trigger date.
      renewalDate: plan === 'Monthly' ? sourceDate : null,
      sourceDate, orderStatus: line.order?.status ?? null,
      note: plan === 'Lifetime' ? 'No scheduled renewal' :
        plan === 'Monthly' ? (sourceDate ? '' : 'Renewal date not recorded') : 'Confirm plan with the original sale',
    }
  })
  // Keep historical renewal-ledger rows visible even if an order item cannot be read.
  for (const ledger of ledgers) {
    if (matchedOrders.has(ledger.order_id)) continue
    records.push({
      id: 'ledger-' + ledger.id, orderId: ledger.order_id,
      name: ledger.customer_name, email: ledger.email, phone: ledger.phone || '',
      packageName: 'Canva (order item unavailable)', plan: 'Needs review',
      purchaseDate: validDate(ledger.purchase_date), renewalDate: null,
      sourceDate: validDate(ledger.expiry_date), orderStatus: null, note: 'Verify plan against original sale',
    })
  }
  return records.sort((a, b) => {
    const dueA = a.renewalDate ?? '9999-12-31', dueB = b.renewalDate ?? '9999-12-31'
    return dueA.localeCompare(dueB) || (b.purchaseDate ?? '').localeCompare(a.purchaseDate ?? '') || a.id.localeCompare(b.id)
  })
}
const recordStatus = (record: CanvaRecord, today: string): Status => {
  if (record.orderStatus === 'CANCELLED') return 'Cancelled'
  if (record.orderStatus === 'REFUNDED') return 'Refunded'
  if (!record.orderStatus || ['DRAFT', 'PENDING'].includes(record.orderStatus)) return 'Needs review'
  if (record.plan === 'Lifetime') return 'Lifetime'
  const end = dayNumber(record.renewalDate), start = dayNumber(today)
  if (record.plan !== 'Monthly' || end === null || start === null) return 'Needs review'
  const days = end - start
  return days < 0 ? 'Expired' : days <= 7 ? 'Expiring Soon' : 'Active'
}

const PAGE_SIZE = 200
async function loadLedger(): Promise<Ledger[]> {
  const rows: Ledger[] = []
  for (let start = 0; ; start += PAGE_SIZE) {
    // This view exists in the deployed migrations but not the older generated Database type.
    const { data, error } = await (supabase as any).from('canva_customer_renewals')
      .select('id,order_id,customer_id,customer_name,email,phone,purchase_date,expiry_date')
      .order('id').range(start, start + PAGE_SIZE - 1)
    if (error) throw error
    const page = (data ?? []) as Ledger[]
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
}
async function loadCanvaSales(): Promise<OrderLine[]> {
  const rows: OrderLine[] = []
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await supabase.from('order_items')
      .select('id,order_id,item_name,sku_snapshot,price:product_prices!order_items_price_id_fkey(label,price_code,validity_days),order:orders!order_items_order_id_fkey(order_date,status,customer:customers!orders_customer_id_fkey(name,email,phone))')
      .eq('division', 'DIGITAL')
      .or('item_name.ilike.%canva%,sku_snapshot.ilike.%canva%')
      .order('id').range(start, start + PAGE_SIZE - 1)
    if (error) throw error
    const page = (data ?? []) as unknown as OrderLine[]
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
}
const csvCell = (value: string): string => {
  const safe = /^[\s]*[=+\-@]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}
const errorMessage = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Unknown error'
const statusClass = (status: Status) => status === 'Active' || status === 'Lifetime' ? 'status-active' :
  status === 'Expiring Soon' || status === 'Expired' || status === 'Needs review' ? 'status-warning' : 'status-muted'

export default function CanvaCustomersView() {
  const [rows, setRows] = useState<CanvaRecord[]>([])
  const [search, setSearch] = useState('')
  const [plan, setPlan] = useState('All')
  const [status, setStatus] = useState('All')
  const [renewalMonth, setRenewalMonth] = useState('')
  const [today, setToday] = useState(() => businessToday())
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setBusy(true); setError(''); setNotice('')
    const [ledger, sales] = await Promise.allSettled([loadLedger(), loadCanvaSales()])
    const ledgers = ledger.status === 'fulfilled' ? ledger.value : []
    const lines = sales.status === 'fulfilled' ? sales.value : []
    if (ledger.status === 'rejected' || sales.status === 'rejected') {
      const messages = [
        ledger.status === 'rejected' ? 'Renewal ledger: ' + errorMessage(ledger.reason) : '',
        sales.status === 'rejected' ? 'Order details: ' + errorMessage(sales.reason) : '',
      ].filter(Boolean)
      setError('Some customer information could not be loaded. Dates or plans that could not be verified are not inferred. ' + messages.join(' · '))
    }
    setRows(assemble(ledgers, lines)); setToday(businessToday()); setBusy(false)
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const timer = window.setInterval(() => setToday(businessToday()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(row =>
      (plan === 'All' || row.plan === plan) &&
      (status === 'All' || recordStatus(row, today) === status) &&
      (!renewalMonth || row.renewalDate?.slice(0, 7) === renewalMonth) &&
      (!q || [row.name, row.email, row.phone, row.packageName, row.plan].join(' ').toLowerCase().includes(q)),
    )
  }, [rows, search, plan, status, renewalMonth, today])

  const copy = async (value: string, label: string) => {
    if (!value) return
    try { await navigator.clipboard.writeText(value); setNotice(label + ' copied.') }
    catch { setNotice('Clipboard unavailable. You can select and copy the text manually.') }
  }
  const exportCsv = () => {
    const cols = ['Customer Name', 'Email', 'Phone', 'Package', 'Plan', 'Purchase Date', 'Renewal Date', 'Renewal Status', 'Note']
    const values = filtered.map(row => [
      row.name, row.email, row.phone, row.packageName, row.plan, row.purchaseDate ?? '',
      row.renewalDate ?? '', recordStatus(row, today), row.note,
    ])
    const csv = [cols, ...values].map(row => row.map(csvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'vexora-canva-customers.csv'; a.click(); URL.revokeObjectURL(url)
  }
  const n = (value: Status) => rows.filter(row => recordStatus(row, today) === value).length
  return (
    <section className="content-section">
      <div className="page-heading">
        <div><p className="eyebrow">DIGITAL CUSTOMER OPERATIONS</p><h1>Canva Customers</h1><p className="muted">All-time Canva purchase history, lifetime accounts and recorded monthly renewal dates.</p></div>
        <div className="analytics-actions">
          <button className="secondary-btn" onClick={exportCsv} disabled={busy || !filtered.length}><Download size={15}/> Export CSV</button>
          <button className="secondary-btn" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> Refresh</button>
        </div>
      </div>
      <div className="metrics-grid">
        <div className="metric-card"><div className="metric-top">Active monthly</div><strong>{n('Active')}</strong><small>Recorded renewal dates</small></div>
        <div className="metric-card"><div className="metric-top">Expiring soon</div><strong>{n('Expiring Soon')}</strong><small>Within the next 7 days</small></div>
        <div className="metric-card"><div className="metric-top">Expired</div><strong>{n('Expired')}</strong><small>Renewal follow-up required</small></div>
        <div className="metric-card"><div className="metric-top">Lifetime accounts</div><strong>{rows.filter(row => row.plan === 'Lifetime').length}</strong><small>Recorded lifetime purchases</small></div>
      </div>
      <div className="panel month-toolbar" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
        <label>Plan <select className="secondary-btn" value={plan} onChange={e => setPlan(e.target.value)}>
          <option value="All">All plans</option><option>Monthly</option><option>Lifetime</option><option>Needs review</option>
        </select></label>
        <label>Status <select className="secondary-btn" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="All">All statuses</option>{(['Active', 'Expiring Soon', 'Expired', 'Lifetime', 'Needs review', 'Cancelled', 'Refunded'] as Status[]).map(s => <option key={s}>{s}</option>)}
        </select></label>
        <label>Renewal month <input type="month" aria-label="Filter recorded renewals by month" value={renewalMonth} onChange={e => setRenewalMonth(e.target.value)}/></label>
        <button className="secondary-btn" onClick={() => { setPlan('All'); setStatus('All'); setRenewalMonth(''); setSearch('') }}>Clear filters</button>
      </div>
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="search-box"><Search size={16}/><input aria-label="Search Canva customers" placeholder="Search name, Gmail, phone or plan…" value={search} onChange={e => setSearch(e.target.value)}/></div>
        <span className="muted small-text">{filtered.length} of {rows.length} records · All-time history</span>
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="table-card">
        <table>
          <thead><tr><th>CUSTOMER</th><th>GMAIL / EMAIL</th><th>PHONE / WHATSAPP</th><th>PLAN</th><th>PURCHASED</th><th>RENEWAL DUE</th><th>STATUS</th></tr></thead>
          <tbody>{filtered.map(row => {
            const s = recordStatus(row, today)
            return <tr key={row.id}>
              <td><b>{row.name}</b></td>
              <td><div className="copy-cell"><span>{row.email || '—'}</span>{row.email && <button className="icon-btn" aria-label="Copy email" title="Copy email" onClick={() => void copy(row.email, 'Email')}><Copy size={14}/></button>}</div></td>
              <td><div className="copy-cell"><span>{row.phone || '—'}</span>{row.phone && <button className="icon-btn" aria-label="Copy phone" title="Copy phone" onClick={() => void copy(row.phone, 'Phone')}><Copy size={14}/></button>}</div></td>
              <td><b>{row.plan}</b><br/><span className="muted small-text">{row.packageName}</span></td>
              <td>{displayDate(row.purchaseDate)}</td>
              <td>{row.plan === 'Lifetime' ? 'No scheduled renewal' : row.renewalDate ? displayDate(row.renewalDate) : 'Not verified'}
                {row.plan === 'Needs review' && row.sourceDate && <><br/><span className="muted small-text">Ledger date: {displayDate(row.sourceDate)} (unverified)</span></>}
              </td>
              <td><span className={'status-pill ' + statusClass(s)}>{s}</span>{s === 'Needs review' && row.note && <><br/><span className="muted small-text">{row.note}</span></>}</td>
            </tr>
          })}</tbody>
        </table>
        {busy && <div className="empty-state" role="status">Loading all Canva customer records…</div>}
        {!busy && !error && filtered.length === 0 && <div className="empty-state"><Users size={22}/><p>{rows.length ? 'No records match the selected filters.' : 'No Canva purchase or renewal records found.'}</p></div>}
      </div>
      <p className="muted small-text" style={{ marginTop: 12 }}>Lifetime plans are identified by the recorded sale or catalogue label. Monthly renewal dates come from the existing renewal ledger; missing dates are never guessed. Records without a verified plan or date need review. Status uses Sri Lanka time.</p>
    </section>
  )
}
