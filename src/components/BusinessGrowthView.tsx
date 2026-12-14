import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, ArrowDownRight, CircleDollarSign, RefreshCw, TrendingUp, Users, Wallet } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '../lib/supabase'

const TZ = 'Asia/Colombo'
const money = (value: number) => new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 0 }).format(value)
const dateParts = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
const addDays = (value: string, days: number) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}
const localMidnightUtc = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day) - 330 * 60_000).toISOString()
}
const getPeriods = () => {
  const today = dateParts(new Date())
  const [year, month, day] = today.split('-').map(Number)
  const currentStart = `${year}-${String(month).padStart(2, '0')}-01`
  const previousMonthDate = new Date(Date.UTC(year, month - 2, 1))
  const previousYear = previousMonthDate.getUTCFullYear()
  const previousMonth = previousMonthDate.getUTCMonth() + 1
  const previousStart = `${previousYear}-${String(previousMonth).padStart(2, '0')}-01`
  const previousMonthDays = new Date(Date.UTC(previousYear, previousMonth, 0)).getUTCDate()
  const comparableDay = Math.min(day, previousMonthDays)
  return {
    today,
    current: { start: currentStart, end: addDays(today, 1), label: 'Current month · to date' },
    previous: { start: previousStart, end: addDays(previousStart, comparableDay), label: 'Previous month · same days' },
    title: new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    previousTitle: new Date(Date.UTC(previousYear, previousMonth - 1, 1)).toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    day,
    comparableDay,
  }
}
const percentChange = (current: number, previous: number) => previous === 0 ? (current > 0 ? null : 0) : ((current - previous) / Math.abs(previous)) * 100

type Snapshot = {
  sales: number
  orders: number
  customers: number
  cash: number
  refunds: number
  expenses: number
  grossProfit: number
  costedLines: number
  uncostedLines: number
  averageOrder: number
  netCash: number
  netOperating: number
}

const emptySnapshot = (): Snapshot => ({ sales: 0, orders: 0, customers: 0, cash: 0, refunds: 0, expenses: 0, grossProfit: 0, costedLines: 0, uncostedLines: 0, averageOrder: 0, netCash: 0, netOperating: 0 })

function calculateSnapshot(period: { start: string; end: string }, data: any[]): Snapshot {
  const [orders, payments, refunds, expenses, customers, items] = data
  const periodOrders = orders.filter((row: any) => row.order_date >= period.start && row.order_date < period.end && !['CANCELLED', 'DRAFT', 'VOIDED'].includes(row.status))
  const orderIds = new Set(periodOrders.map((row: any) => row.id))
  const periodItems = items.filter((row: any) => orderIds.has(row.order_id))
  const sales = periodOrders.reduce((sum: number, row: any) => sum + Number(row.total_amount || 0), 0)
  const cash = payments.filter((row: any) => row.payment_date >= period.start && row.payment_date < period.end && row.status === 'RECEIVED').reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0)
  const returned = refunds.filter((row: any) => row.refund_date >= period.start && row.refund_date < period.end && row.status === 'COMPLETED').reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0)
  const paidExpenses = expenses.filter((row: any) => row.expense_date >= period.start && row.expense_date < period.end && row.payment_status === 'PAID').reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0)
  const newCustomers = customers.filter((row: any) => {
    const createdDate = dateParts(new Date(row.created_at))
    return createdDate >= period.start && createdDate < period.end
  }).length
  const costed = periodItems.filter((row: any) => row.unit_cost !== null && row.unit_cost !== undefined)
  const grossProfit = costed.reduce((sum: number, row: any) => sum + Number(row.line_total || 0) - Number(row.unit_cost || 0) * Number(row.quantity || 0), 0)
  return {
    sales, orders: periodOrders.length, customers: newCustomers, cash, refunds: returned, expenses: paidExpenses,
    grossProfit, costedLines: costed.length, uncostedLines: periodItems.length - costed.length,
    averageOrder: periodOrders.length ? sales / periodOrders.length : 0,
    netCash: cash - returned - paidExpenses,
    netOperating: grossProfit - paidExpenses,
  }
}

export default function BusinessGrowthView() {
  const [data, setData] = useState<any[][]>([[], [], [], [], [], []])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')

  const load = useCallback(async () => {
    setRefreshing(true)
    setError('')
    const periods = getPeriods()
    const [ordersResult, paymentsResult, refundsResult, expensesResult, customersResult] = await Promise.all([
      supabase.from('orders').select('id,order_date,total_amount,status,customer_id').gte('order_date', periods.previous.start).lt('order_date', periods.current.end),
      supabase.from('payments').select('amount,payment_date,status,order_id').gte('payment_date', periods.previous.start).lt('payment_date', periods.current.end),
      supabase.from('refunds').select('amount,refund_date,status,order_id').gte('refund_date', periods.previous.start).lt('refund_date', periods.current.end),
      supabase.from('expenses').select('amount,expense_date,payment_status,division,category').gte('expense_date', periods.previous.start).lt('expense_date', periods.current.end),
      supabase.from('customers').select('id,created_at').gte('created_at', localMidnightUtc(periods.previous.start)).lt('created_at', localMidnightUtc(periods.current.end)),
    ])
    const firstError = [ordersResult.error, paymentsResult.error, refundsResult.error, expensesResult.error, customersResult.error].find(Boolean)
    if (firstError) {
      setError(firstError.message)
      setLoading(false)
      setRefreshing(false)
      return
    }
    const orderRows = ordersResult.data ?? []
    const orderIds = orderRows.map(row => row.id)
    let itemRows: any[] = []
    if (orderIds.length) {
      const { data: fetchedItems, error: itemError } = await supabase.from('order_items')
        .select('order_id,item_name,division,quantity,unit_cost,line_total,product_id')
        .in('order_id', orderIds)
      if (itemError) {
        setError(itemError.message)
        setLoading(false)
        setRefreshing(false)
        return
      }
      itemRows = fetchedItems ?? []
    }
    setData([orderRows, paymentsResult.data ?? [], refundsResult.data ?? [], expensesResult.data ?? [], customersResult.data ?? [], itemRows])
    setUpdatedAt(new Date().toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ }))
    setLoading(false)
    setRefreshing(false)
  }, [])

  useEffect(() => {
    void load()
    const interval = window.setInterval(() => void load(), 60_000)
    const channel = supabase.channel('vexora-business-growth-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'refunds' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, () => void load())
      .subscribe()
    return () => {
      window.clearInterval(interval)
      void supabase.removeChannel(channel)
    }
  }, [load])

  const periods = useMemo(() => getPeriods(), [updatedAt])
  const snapshots = useMemo(() => ({
    current: calculateSnapshot(periods.current, data),
    previous: calculateSnapshot(periods.previous, data),
  }), [periods, data])
  const divisions = useMemo(() => {
    const orders = data[0].filter((row: any) => row.order_date >= periods.current.start && row.order_date < periods.current.end && !['CANCELLED', 'DRAFT', 'VOIDED'].includes(row.status))
    const ids = new Set(orders.map((row: any) => row.id))
    const map = new Map<string, { name: string; sales: number; cost: number; units: number }>()
    for (const item of data[5].filter((row: any) => ids.has(row.order_id))) {
      const key = item.division || 'OTHER'
      const value = map.get(key) ?? { name: key, sales: 0, cost: 0, units: 0 }
      value.sales += Number(item.line_total || 0)
      value.cost += Number(item.unit_cost || 0) * Number(item.quantity || 0)
      value.units += Number(item.quantity || 0)
      map.set(key, value)
    }
    return [...map.values()].sort((a, b) => b.sales - a.sales)
  }, [data, periods])
  const products = useMemo(() => {
    const orders = data[0].filter((row: any) => row.order_date >= periods.current.start && row.order_date < periods.current.end && !['CANCELLED', 'DRAFT', 'VOIDED'].includes(row.status))
    const ids = new Set(orders.map((row: any) => row.id))
    const map = new Map<string, { name: string; sales: number; units: number }>()
    for (const item of data[5].filter((row: any) => ids.has(row.order_id))) {
      const key = item.product_id || item.item_name
      const value = map.get(key) ?? { name: item.item_name, sales: 0, units: 0 }
      value.sales += Number(item.line_total || 0)
      value.units += Number(item.quantity || 0)
      map.set(key, value)
    }
    return [...map.values()].sort((a, b) => b.sales - a.sales).slice(0, 5)
  }, [data, periods])

  const metricCards = [
    { label: 'Booked sales', key: 'sales' as const, icon: CircleDollarSign, format: money },
    { label: 'Orders placed', key: 'orders' as const, icon: Activity, format: (n: number) => n.toLocaleString() },
    { label: 'New customers', key: 'customers' as const, icon: Users, format: (n: number) => n.toLocaleString() },
    { label: 'Cash collected', key: 'cash' as const, icon: ArrowDownRight, format: money },
    { label: 'Paid expenses', key: 'expenses' as const, icon: Wallet, format: money },
    { label: 'Estimated gross profit', key: 'grossProfit' as const, icon: TrendingUp, format: money },
  ]

  return <section className="growth-panel panel">
    <div className="growth-heading">
      <div><p className="eyebrow">LIVE BUSINESS INTELLIGENCE</p><h2>Month-over-month growth</h2><p className="muted">{periods.title} month-to-date vs {periods.previousTitle} first {periods.comparableDay} days · Sri Lanka business time</p></div>
      <div className="growth-live-actions"><span className="growth-live-dot">LIVE</span><button className="secondary-btn compact" onClick={() => void load()} disabled={refreshing}><RefreshCw size={14}/>{refreshing ? 'Updating…' : 'Refresh'}</button></div>
    </div>
    {error && <p className="error-text">{error}</p>}
    <div className="growth-period-labels"><span><b>Current</b> · {periods.current.start} to {periods.today}</span><span><b>Previous</b> · {periods.previous.start} to {addDays(periods.previous.end, -1)}</span></div>
    <div className="growth-metric-grid">
      {metricCards.map(card => {
        const Icon = card.icon
        const current = snapshots.current[card.key]
        const previous = snapshots.previous[card.key]
        const change = percentChange(current, previous)
        return <div className="growth-metric" key={card.key}>
          <div className="growth-metric-top"><span>{card.label}</span><Icon size={16}/></div>
          <strong>{card.format(current)}</strong>
          <div className="growth-comparison"><span>Prev. {card.format(previous)}</span><b className={change === null ? 'growth-new' : change >= 0 ? 'growth-up' : 'growth-down'}>{change === null ? 'NEW' : `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`}</b></div>
        </div>
      })}
    </div>
    <div className="growth-analysis-grid">
      <div className="growth-chart-card">
        <div className="panel-heading"><div><h3>Current vs previous month</h3><p className="muted">Comparable month-to-date values · LKR</p></div></div>
        <div className="growth-chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={[
          { metric: 'Sales', current: snapshots.current.sales, previous: snapshots.previous.sales },
          { metric: 'Cash', current: snapshots.current.cash, previous: snapshots.previous.cash },
          { metric: 'Expenses', current: snapshots.current.expenses, previous: snapshots.previous.expenses },
          { metric: 'Gross profit', current: snapshots.current.grossProfit, previous: snapshots.previous.grossProfit },
        ]}><CartesianGrid stroke="rgba(190,226,237,.10)" vertical={false}/><XAxis dataKey="metric" axisLine={false} tickLine={false} tick={{ fill: '#9fb0b8', fontSize: 10 }}/><YAxis axisLine={false} tickLine={false} tick={{ fill: '#9fb0b8', fontSize: 9 }} tickFormatter={v => v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)}/><Tooltip formatter={(value) => money(Number(value))} contentStyle={{ background: '#101b21', border: '1px solid rgba(190,226,237,.18)', borderRadius: 10, fontSize: 11 }}/><Bar dataKey="previous" name="Previous month" fill="#73838c" radius={[5,5,0,0]}/><Bar dataKey="current" name="Current month" fill="#35d8e8" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></div>
      </div>
      <div className="growth-insight-card">
        <div className="panel-heading"><div><h3>Business health signals</h3><p className="muted">Key indicators from the current period</p></div></div>
        <div className="growth-insight-row"><span>Average order value</span><b>{money(snapshots.current.averageOrder)}</b></div>
        <div className="growth-insight-row"><span>Net cash movement</span><b className={snapshots.current.netCash >= 0 ? 'growth-up' : 'growth-down'}>{money(snapshots.current.netCash)}</b></div>
        <div className="growth-insight-row"><span>Operating result estimate</span><b className={snapshots.current.netOperating >= 0 ? 'growth-up' : 'growth-down'}>{money(snapshots.current.netOperating)}</b></div>
        <div className="growth-insight-row"><span>Completed refunds</span><b>{money(snapshots.current.refunds)}</b></div>
        <div className="growth-insight-row"><span>Cost coverage</span><b>{snapshots.current.costedLines + snapshots.current.uncostedLines ? Math.round(snapshots.current.costedLines / (snapshots.current.costedLines + snapshots.current.uncostedLines) * 100) : 0}%</b></div>
        <p className="growth-footnote">Gross profit is calculated only for order lines with a saved unit cost. Operating result is an estimate, not audited net profit.</p>
      </div>
    </div>
    <div className="growth-bottom-grid">
      <div className="growth-table-card"><div className="panel-heading"><div><h3>Division performance</h3><p className="muted">Current month product sales and estimated margin</p></div></div>
        {divisions.length ? divisions.map(row => <div className="growth-list-row" key={row.name}><div><b>{row.name}</b><small>{row.units} units</small></div><div><b>{money(row.sales)}</b><small>Est. margin {money(row.sales - row.cost)}</small></div></div>) : <div className="empty-state">No current-month order items.</div>}
      </div>
      <div className="growth-table-card"><div className="panel-heading"><div><h3>Top products</h3><p className="muted">Ranked by current month sales</p></div></div>
        {products.length ? products.map((row, index) => <div className="growth-list-row" key={row.name}><div><b>{String(index + 1).padStart(2, '0')} · {row.name}</b><small>{row.units} units sold</small></div><b>{money(row.sales)}</b></div>) : <div className="empty-state">No current-month product sales.</div>}
      </div>
    </div>
    <div className="growth-footer"><span>Auto-refreshes every 60 seconds and listens for database changes.</span><span>Last update: {updatedAt || 'Loading…'}</span></div>
    {loading && <div className="growth-loading">Calculating live comparison…</div>}
  </section>
}
