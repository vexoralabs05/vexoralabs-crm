import { useId } from 'react'
import { financeComposition } from './finance-charts'

const currency=(amount:number)=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR',maximumFractionDigits:2,minimumFractionDigits:0}).format(amount)
type Props={booked:number|null;accrued:number|null;refunds:number|null;profit:number|null;periodLabel:string;loading:boolean}
export default function OverviewRevenueDonut({booked,accrued,refunds,profit,periodLabel,loading}:Props){
 const headingId=useId()
 const ready=booked!==null&&accrued!==null&&refunds!==null&&profit!==null&&[booked,accrued,refunds,profit].every(Number.isFinite)
 const composition=ready&&booked>=0&&accrued>=0&&refunds>=0?financeComposition(booked,accrued,0,refunds,'Profit'):null
 const chartable=composition!==null&&composition.denominator>0
 const loss=ready&&profit<0
 let offset=0
 const rows=[{label:'Accrued expenses incl. fees',value:accrued,color:'#f0ae60'},{label:'Completed refunds',value:refunds,color:'#eb737d'},{label:'Profit',value:profit===null?null:Math.max(0,profit),color:'#48bd95'}]
 return <section className="panel pro-revenue-donut" aria-labelledby={headingId}>
  <div className="panel-heading"><div><h2 id={headingId}>Revenue allocation</h2><p className="muted">{periodLabel} · LKR</p></div><span className="pill">RECORDED</span></div>
  {!ready?<p className="muted" role="status">{loading?'Loading revenue allocation…':'Revenue allocation unavailable. Refresh to retry.'}</p>:<>
  <div className="pro-revenue-layout">
   <div className="pro-revenue-ring">
    {chartable?<svg viewBox="0 0 120 120" aria-hidden="true" className="pro-revenue-svg" key={periodLabel+'|'+booked+'|'+accrued+'|'+refunds}>
      <circle cx="60" cy="60" r="48" fill="none" stroke="#34454f" strokeWidth="13"/>
      {composition.slices.map(slice=>{const portion=slice.amount/composition.denominator*100;const shift=offset;offset+=portion;return <circle key={slice.name} cx="60" cy="60" r="48" fill="none" stroke={slice.color} strokeWidth="13" pathLength="100" strokeDasharray={portion+' '+Math.max(0,100-portion)} strokeDashoffset={-shift} transform="rotate(-90 60 60)"/>})}
    </svg>:<div className="pro-revenue-empty-ring" aria-hidden="true"/>}
    <div className="pro-revenue-center"><small>Booked sales</small><strong>{currency(booked)}</strong></div>
   </div>
   <dl className="pro-revenue-legend">{rows.map(row=><div key={row.label}><dt><span style={{background:row.color}} aria-hidden="true"/>{row.label}</dt><dd>{row.value===null?'—':currency(row.value)}</dd></div>)}
    {loss&&<div className="pro-revenue-loss"><dt>Recorded loss</dt><dd>{currency(Math.abs(profit))}</dd></div>}
   </dl>
  </div>
  <p className="muted pro-revenue-explanation">{!composition?'Signed adjustments cannot be represented by nonnegative chart slices; exact amounts are shown.':loss?'Costs and refunds exceed booked sales. Ring shows cost and refund composition, with the loss shown separately.':!chartable?'No recorded revenue, expenses or refunds in this period.':'Booked sales less accrued expenses (including fees) and completed refunds equals recorded profit. Not a cash balance.'}</p>
  </>}
 </section>
}
