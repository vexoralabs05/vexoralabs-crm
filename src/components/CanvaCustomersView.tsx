import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Download, Search, Users, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { downloadXlsx } from '../lib/export-xlsx'
import {matchesRecord,exportScope} from '../lib/record-discovery'

type Ledger = {
  id: string; order_id: string; customer_name: string; email: string;
  phone: string | null; purchase_date: string;
}
type OrderLine = {
  id: string; order_id: string;
  order: { order_date: string; status: string; customer: {
    name: string; email: string | null; phone: string | null
  } | null } | null;
}
type HistoricalOrder = { id: string; order_date: string; status: string }
type OrderStatus = 'Paid' | 'Partially paid' | 'Confirmed' | 'Pending' | 'Draft' | 'Cancelled' | 'Refunded' | 'Unknown'
type CanvaRecord = {
  id: string; name: string; email: string; phone: string;
  purchaseDate: string | null; orderStatus: OrderStatus;
}

const validDate = (value: string | null | undefined): string | null => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value + 'T00:00:00.000Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}
const displayDate = (value: string | null): string =>
  validDate(value) && value
    ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00.000Z'))
    : '—'

const orderStatus = (status: string | null | undefined): OrderStatus => {
  const labels: Record<string, OrderStatus> = {
    PAID: 'Paid', PARTIALLY_PAID: 'Partially paid', CONFIRMED: 'Confirmed',
    PENDING: 'Pending', DRAFT: 'Draft', CANCELLED: 'Cancelled', REFUNDED: 'Refunded',
  }
  return status ? labels[status] ?? 'Unknown' : 'Unknown'
}

// All booked Canva purchases are lifetime access. The legacy renewal ledger is
// retained only as a source of invitation/contact and purchase history, never dates
// that imply an expiration. One record per order avoids duplicate customer invitations.
const assemble = (ledgers: Ledger[], lines: OrderLine[], historical: HistoricalOrder[]): CanvaRecord[] => {
  const byOrder = new Map(ledgers.map(row => [row.order_id, row]))
  const olderOrders = new Map(historical.map(row => [row.id, row]))
  const seen = new Set<string>()
  const records: CanvaRecord[] = []
  for (const line of lines) {
    if (seen.has(line.order_id)) continue
    seen.add(line.order_id)
    const ledger = byOrder.get(line.order_id)
    const customer = line.order?.customer
    const order = line.order ?? olderOrders.get(line.order_id)
    records.push({
      id: line.order_id,
      name: ledger?.customer_name || customer?.name || 'Customer details unavailable',
      email: ledger?.email || customer?.email || '', phone: ledger?.phone || customer?.phone || '',
      purchaseDate: validDate(order?.order_date) ?? validDate(ledger?.purchase_date),
      orderStatus: orderStatus(order?.status),
    })
  }
  // Keep historical invite records even when the corresponding order item is missing.
  for (const ledger of ledgers) {
    if (seen.has(ledger.order_id)) continue
    const order = olderOrders.get(ledger.order_id)
    records.push({
      id: ledger.order_id, name: ledger.customer_name, email: ledger.email,
      phone: ledger.phone || '',
      purchaseDate: validDate(order?.order_date) ?? validDate(ledger.purchase_date),
      orderStatus: orderStatus(order?.status),
    })
  }
  return records.sort((a, b) =>
    (b.purchaseDate ?? '').localeCompare(a.purchaseDate ?? '') || a.id.localeCompare(b.id),
  )
}

const PAGE_SIZE = 200
async function loadLedger(): Promise<Ledger[]> {
  const rows: Ledger[] = []
  for (let start = 0; ; start += PAGE_SIZE) {
    // Legacy view exists in deployed migrations, but not the older generated type.
    // Deliberately do not fetch its expiry or computed renewal status columns.
    const { data, error } = await (supabase as any).from('canva_customer_renewals')
      .select('id,order_id,customer_name,email,phone,purchase_date')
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
      .select('id,order_id,order:orders!order_items_order_id_fkey(order_date,status,customer:customers!orders_customer_id_fkey(name,email,phone))')
      .eq('division', 'DIGITAL').or('item_name.ilike.%canva%,sku_snapshot.ilike.%canva%')
      .order('id').range(start, start + PAGE_SIZE - 1)
    if (error) throw error
    const page = (data ?? []) as unknown as OrderLine[]
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
}
async function loadHistoricalOrders(ledgers: Ledger[], lines: OrderLine[]): Promise<HistoricalOrder[]> {
  const known = new Set(lines.filter(line => line.order).map(line => line.order_id))
  const missing = [...new Set([...ledgers.map(row => row.order_id), ...lines.map(row => row.order_id)])].filter(id => !known.has(id))
  const rows: HistoricalOrder[] = []
  for (let index = 0; index < missing.length; index += 100) {
    const { data, error } = await supabase.from('orders').select('id,order_date,status').in('id', missing.slice(index, index + 100))
    if (error) throw error
    rows.push(...(data ?? []))
  }
  return rows
}
const errorMessage = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Unknown error'
const statusClass = (status: OrderStatus) =>
  ['Paid', 'Confirmed'].includes(status) ? 'status-active' :
    ['Partially paid', 'Pending', 'Draft'].includes(status) ? 'status-warning' : 'status-muted'
const statusOptions: OrderStatus[] = ['Paid', 'Partially paid', 'Confirmed', 'Pending', 'Draft', 'Cancelled', 'Refunded', 'Unknown']
const booked = (row: CanvaRecord) => ['Paid', 'Partially paid', 'Confirmed'].includes(row.orderStatus)

export default function CanvaCustomersView() {
  const [rows, setRows] = useState<CanvaRecord[]>([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('All')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [page,setPage]=useState(1)

  const load = useCallback(async () => {
    setBusy(true); setError(''); setNotice('')
    const [ledger, sales] = await Promise.allSettled([loadLedger(), loadCanvaSales()])
    const ledgers = ledger.status === 'fulfilled' ? ledger.value : []
    const lines = sales.status === 'fulfilled' ? sales.value : []
    const messages = [
      ledger.status === 'rejected' ? 'Customer history: ' + errorMessage(ledger.reason) : '',
      sales.status === 'rejected' ? 'Order details: ' + errorMessage(sales.reason) : '',
    ].filter(Boolean)
    let historical: HistoricalOrder[] = []
    try { historical = await loadHistoricalOrders(ledgers, lines) }
    catch (e) { messages.push('Historical order statuses: ' + errorMessage(e)) }
    if (messages.length) setError('Some customer information could not be loaded. Unavailable order statuses are marked Unknown. ' + messages.join(' · '))
    setRows(assemble(ledgers, lines, historical)); setBusy(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(row => (status === 'All' || row.orderStatus === status) &&
      matchesRecord(q,[row.id,row.name,row.email,row.phone,row.orderStatus,'Canva Lifetime']))
  }, [rows, search, status])

  const maxPage=Math.max(1,Math.ceil(filtered.length/50)),currentPage=Math.min(page,maxPage),pageRows=filtered.slice((currentPage-1)*50,currentPage*50)
  const copy = async (value: string, label: string) => {
    if (!value) return
    try { await navigator.clipboard.writeText(value); setNotice(label + ' copied.') }
    catch { setNotice('Clipboard unavailable. You can select and copy the text manually.') }
  }
  const exportExcel = (selected: CanvaRecord[] = filtered, single = false) => {
    const headers = ['Customer Name', 'Email', 'Phone', 'Plan', 'Purchase Date', 'Order Status']
    const values = selected.map(row => [row.name, row.email, row.phone, 'Canva Lifetime', row.purchaseDate, row.orderStatus])
    downloadXlsx(single ? 'vexora-canva-lifetime-customer.xlsx' : 'vexora-canva-lifetime-customers.xlsx', 'Canva Customers', headers, values)
  }
  return (
    <section className="content-section">
      <div className="page-heading">
        <div><p className="eyebrow">DIGITAL CUSTOMER OPERATIONS</p><h1>Canva Customers</h1><p className="muted">All-time Canva Lifetime customer and invitation records.</p></div>
        <div className="analytics-actions">
          <button className="secondary-btn" onClick={() => exportExcel()} disabled={busy || !!error || !filtered.length}><Download size={15}/> Export Excel ({filtered.length})</button>
          <button className="secondary-btn" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> Refresh</button>
        </div>
      </div>
      <div className="metrics-grid">
        <div className="metric-card"><div className="metric-top">Lifetime bookings</div><strong>{busy||error?'—':rows.filter(booked).length}</strong><small>Confirmed, part-paid or paid orders</small></div>
        <div className="metric-card"><div className="metric-top">Pending / draft</div><strong>{busy||error?'—':rows.filter(row => ['Pending', 'Draft'].includes(row.orderStatus)).length}</strong><small>Orders not yet confirmed</small></div>
        <div className="metric-card"><div className="metric-top">Cancelled / refunded</div><strong>{busy||error?'—':rows.filter(row => ['Cancelled', 'Refunded'].includes(row.orderStatus)).length}</strong><small>Historical records retained</small></div>
        <div className="metric-card"><div className="metric-top">Total records</div><strong>{busy||error?'—':rows.length}</strong><small>All-time customer orders</small></div>
      </div>
      <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="search-box"><Search size={16}/><input aria-label="Search Canva customers" placeholder="Search name, Gmail or phone…" value={search} onChange={e => {setSearch(e.target.value);setPage(1)}}/></div>
        <label className="muted small-text">Order status <select className="secondary-btn" value={status} onChange={e => {setStatus(e.target.value);setPage(1)}}>
          <option value="All">All statuses</option>{statusOptions.map(s => <option key={s}>{s}</option>)}
        </select></label>
        <button className="secondary-btn" onClick={() => { setStatus('All'); setSearch('');setPage(1) }}>Clear filters</button>
        <span className="muted small-text">{busy?'Loading…':error?'Partial records · refresh for complete totals':exportScope('All Canva lifetime records',filtered.length,'Purchase date (Colombo)')}</span>
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="table-card mobile-record-table canva-directory" role="region" tabIndex={0} aria-label="Canva customer records">
        <table>
          <thead><tr><th>CUSTOMER</th><th>GMAIL / EMAIL</th><th>PHONE / WHATSAPP</th><th>PLAN</th><th>PURCHASED</th><th>ORDER STATUS</th><th>EXPORT</th></tr></thead>
          <tbody>{!busy&&pageRows.map(row => <tr key={row.id}>
            <td data-label="Customer"><b>{row.name}</b></td>
            <td data-label="Email"><div className="copy-cell"><span>{row.email || '—'}</span>{row.email && <button className="icon-btn" aria-label="Copy email" title="Copy email" onClick={() => void copy(row.email, 'Email')}><Copy size={14}/></button>}</div></td>
            <td data-label="Phone"><div className="copy-cell"><span>{row.phone || '—'}</span>{row.phone && <button className="icon-btn" aria-label="Copy phone" title="Copy phone" onClick={() => void copy(row.phone, 'Phone')}><Copy size={14}/></button>}</div></td>
            <td data-label="Plan"><span className="status-pill status-active">Canva Lifetime</span></td>
            <td data-label="Purchased">{displayDate(row.purchaseDate)}</td>
            <td data-label="Order status"><span className={'status-pill ' + statusClass(row.orderStatus)}>{row.orderStatus}</span></td>
            <td data-label="Export"><button className="secondary-btn compact" aria-label="Export customer to Excel" title="Export customer to Excel" disabled={busy||!!error} onClick={() => exportExcel([row], true)}><Download size={14}/> Excel</button></td>
          </tr>)}</tbody>
        </table>
        {busy && <div className="empty-state" role="status">Loading all Canva customer records…</div>}
        {!busy && !error && filtered.length === 0 && <div className="empty-state"><Users size={22}/><p>{rows.length ? 'No records match the selected filters.' : 'No Canva customer records found.'}</p></div>}
      </div>
      {!busy&&filtered.length>50&&<div className="directory-pagination" aria-label="Canva customer pages"><button className="secondary-btn compact" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage} of {maxPage}</span><button className="secondary-btn compact" disabled={currentPage>=maxPage} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
      <p className="muted small-text" style={{ marginTop: 12 }}>Canva is provided as lifetime access. Historical orders and customer invitation details are retained; no recurring renewal or expiry date applies.</p>
    </section>
  )
}
