import {useEffect,useId,useState} from 'react'
import {Activity,ArrowUpRight,ChartNoAxesCombined} from 'lucide-react'
import {Area,AreaChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis,ReferenceLine} from 'recharts'
import type {DailyOverviewRow} from '../lib/overview-daily'
import {miniTrendPoints} from '../lib/overview-daily'

const currency=(n:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2}).format(n)
const sum=(rows:DailyOverviewRow[],field:MetricKey)=>rows.reduce((acc,row)=>acc+Math.round(row[field]*100),0)/100
type MetricKey='Sales'|'Expenses'|'Received'|'Paid'|'Profit'|'NetCash'
type Mode='sales'|'cash'|'profit'
const config:Record<Mode,{key:MetricKey;label:string;color:string}[]>={
 sales:[{key:'Sales',label:'Booked sales',color:'#43bf9c'},{key:'Expenses',label:'Expenses incl. fees',color:'#f0ad59'}],
 cash:[{key:'Received',label:'Cash received',color:'#43bf9c'},{key:'Paid',label:'Cash paid incl. fees',color:'#f0ad59'}],
 profit:[{key:'Profit',label:'Recorded profit',color:'#43bf9c'}],
}
const modes=[['sales','Sales & costs'],['cash','Cash flow'],['profit','Profit']] as const
function useReducedMotion(){
 const [reduced,setReduced]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)
 useEffect(()=>{const media=window.matchMedia('(prefers-reduced-motion: reduce)');const update=()=>setReduced(media.matches);media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[])
 return reduced
}
export function OverviewSparkline({values,tone='sales',ready}:{values:number[];tone?:'sales'|'costs';ready:boolean}){
 const points=ready?miniTrendPoints(values):''
 return <div className={'pro-kpi-spark '+tone} aria-hidden="true">{points&&<svg viewBox="0 0 100 24" preserveAspectRatio="none"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/></svg>}</div>
}
export default function OverviewPerformance({rows,ready,loading,periodLabel,onFinance}:{rows:DailyOverviewRow[];ready:boolean;loading:boolean;periodLabel:string;onFinance:()=>void}){
 const [mode,setMode]=useState<Mode>('sales'),[range,setRange]=useState<'week'|'month'>(()=>typeof window!=='undefined'&&window.matchMedia('(max-width: 650px)').matches?'week':'month')
 const reduced=useReducedMotion(),uid=useId().replace(/[^a-zA-Z0-9_-]/g,'')
 const selected=range==='week'?rows.slice(-7):rows,series=config[mode],activeRows=ready?selected:[]
 const noActivity=ready&&!selected.some(row=>series.some(metric=>row[metric.key]!==0))
 return <section className="panel pro-daily-chart pro-performance-chart" aria-labelledby={uid+'title'}>
  <div className="panel-heading"><div><p className="eyebrow">PERFORMANCE</p><h2 id={uid+'title'}>Business activity</h2><p className="muted">{periodLabel} · {selected.length?selected[0].label+' – '+selected[selected.length-1].label:'No dates'}</p></div><button type="button" className="secondary-btn compact" onClick={onFinance} aria-label="Open finance details"><ArrowUpRight size={16}/></button></div>
  <div className="pro-performance-controls">
   <div className="pro-chart-switch" role="group" aria-label="Chart metric">{modes.map(([key,label])=><button type="button" key={key} className={mode===key?'selected':''} aria-pressed={mode===key} onClick={()=>setMode(key)}>{label}</button>)}</div>
   <div className="pro-chart-switch" role="group" aria-label="Chart date range"><button type="button" className={range==='week'?'selected':''} aria-pressed={range==='week'} onClick={()=>setRange('week')}>7 days</button><button type="button" className={range==='month'?'selected':''} aria-pressed={range==='month'} onClick={()=>setRange('month')}>Month</button></div>
  </div>
  <div className="pro-chart-totals">{series.map(s=><div key={s.key}><span><i className={'pro-legend-dot '+(s.key==='Expenses'||s.key==='Paid'?'costs':'sales')}/>{s.label}</span><strong>{ready?currency(sum(selected,s.key)):'—'}</strong></div>)}</div>
  {!ready?<div className="pro-graph-placeholder" role="status">{loading?'Loading recorded activity…':'Activity unavailable. Refresh to retry.'}</div>:<>
   <div className="pro-graph-scroll" role="region" aria-label="Scrollable business activity chart" tabIndex={0}><div className={'chart-wrap pro-chart-inner '+(range==='month'?'pro-full-month':'')}><ResponsiveContainer width="100%" height="100%" debounce={80}>
    <AreaChart data={activeRows} margin={{top:10,right:14,bottom:5,left:0}}><defs>{series.map(s=><linearGradient key={s.key} id={uid+s.key} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity={.24}/><stop offset="100%" stopColor={s.color} stopOpacity={.01}/></linearGradient>)}</defs>
     <CartesianGrid stroke="#393941" vertical={false} strokeDasharray="3 3"/><XAxis dataKey="label" tick={{fill:'#c4c4ce',fontSize:11}} axisLine={false} tickLine={false} minTickGap={18}/><YAxis width={51} tick={{fill:'#c4c4ce',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={value=>Math.abs(value)>=1000?(value/1000).toFixed(value%1000===0?0:1)+'k':String(value)}/><ReferenceLine y={0} stroke="#53535f"/>
     <Tooltip formatter={x=>currency(Number(x))} cursor={{stroke:'#777783',strokeDasharray:'4 4'}} contentStyle={{background:'#18181e',border:'1px solid #494954',borderRadius:10,color:'#fff'}} labelStyle={{color:'#fff',fontWeight:600}}/>
     {series.map(s=><Area key={s.key} dataKey={s.key} name={s.label} stroke={s.color} fill={'url(#'+uid+s.key+')'} strokeWidth={2.2} type="linear" dot={activeRows.length===1} activeDot={{r:4,strokeWidth:1}} isAnimationActive={!reduced} animationDuration={650}/>)}
    </AreaChart></ResponsiveContainer></div></div>
   {noActivity&&<p className="muted pro-chart-note">No recorded activity for these metrics in this range.</p>}<p className="muted pro-chart-note">Hover or tap to inspect daily values. Switch range to focus on the last seven days or the full month. Dates without recorded transactions show zero recorded activity.</p>
  </>}
 </section>
}
export function OverviewPerformanceHistory({rows,ready,loading,periodLabel,onFinance}:{rows:DailyOverviewRow[];ready:boolean;loading:boolean;periodLabel:string;onFinance:()=>void}){
 const [all,setAll]=useState(false)
 const displayed=(all?rows:rows.slice(-7)).slice().reverse()
 return <section className="panel pro-performance-history" aria-label="Daily performance history"><div className="panel-heading"><div><p className="eyebrow">ACTIVITY HISTORY</p><h2><Activity size={18}/> Daily performance</h2><p className="muted">{periodLabel} · recorded sales, costs and profit</p></div><div className="pro-chart-switch" role="group" aria-label="History range"><button type="button" className={!all?'selected':''} aria-pressed={!all} onClick={()=>setAll(false)}>Latest 7</button><button type="button" className={all?'selected':''} aria-pressed={all} onClick={()=>setAll(true)}>All dates</button></div></div>
 {!ready?<p role="status" className="muted">{loading?'Loading daily records…':'Daily records unavailable.'}</p>:<div className="pro-history-scroll" role="region" tabIndex={0} aria-label="Scrollable daily performance table"><table className="pro-history-table"><thead><tr><th scope="col">Date</th><th scope="col">Orders</th><th scope="col">Booked sales</th><th scope="col">Expenses</th><th scope="col">Profit</th><th scope="col">Cash received</th><th scope="col">Net cash</th></tr></thead><tbody>{displayed.map(r=><tr key={r.date}><th scope="row">{r.label}</th><td>{r.orders}</td><td>{currency(r.Sales)}</td><td>{currency(r.Expenses)}</td><td className={r.Profit<0?'pro-loss':r.Profit>0?'pro-positive':''}>{currency(r.Profit)}</td><td>{currency(r.Received)}</td><td className={r.NetCash<0?'pro-loss':r.NetCash>0?'pro-positive':''}>{currency(r.NetCash)}</td></tr>)}</tbody></table>{!displayed.length&&<p className="muted">No dates in the selected period.</p>}</div>}
 <div className="pro-history-footer"><small className="muted">Recorded activity only • Profit and net cash are different measures.</small><button type="button" className="secondary-btn compact" onClick={onFinance}><ChartNoAxesCombined size={14}/> Finance detail</button></div></section>
}
