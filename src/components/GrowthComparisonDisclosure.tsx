import {useState} from 'react'
import {ChevronDown} from 'lucide-react'
import BusinessGrowthView from './BusinessGrowthView'
import {BusinessPeriodPicker} from './BusinessPeriod'
import './finance-charts.css'
import './analytics-pro.css'
import './report-readable.css'
export default function GrowthComparisonDisclosure(){
 const [open,setOpen]=useState(false)
 return <details className="panel finance-expand" onToggle={e=>setOpen(e.currentTarget.open)}><summary><span><b>Selected month comparison</b><small>Same-day current month or full historical months, with sales, cash, customers and product details</small></span><ChevronDown size={19} aria-hidden="true"/></summary>{open&&<div className="report-subpanel"><div className="panel"><BusinessPeriodPicker/></div><BusinessGrowthView/></div>}</details>
}
