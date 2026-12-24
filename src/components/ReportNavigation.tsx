import type {ReactNode} from 'react'
export function ReportNav<T extends string>({label,sections,value,onChange}:{label:string;sections:readonly {key:T;label:string;count?:string}[];value:T;onChange:(value:T)=>void}){
 return <nav className="report-section-nav" aria-label={label}>{sections.map(s=><button type="button" className={'report-section-button '+(value===s.key?'report-section-active':'')} key={s.key} aria-pressed={value===s.key} onClick={()=>onChange(s.key)}><span>{s.label}</span>{s.count&&<small>{s.count}</small>}</button>)}</nav>
}
export function ReportPanel({children,id,label}:{children:ReactNode;id:string;label:string}){
 return <section className="report-subpanel" id={id} aria-label={label}>{children}</section>
}
export function MetricLink({label,onClick,disabled=false}:{label:string;onClick:()=>void;disabled?:boolean}){
 return <button className="report-drill-link" type="button" onClick={onClick} disabled={disabled}>{label}<span aria-hidden="true"> →</span></button>
}
