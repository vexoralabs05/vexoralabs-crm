export const SALARY_PREFIX='staff_salary_v1:'
export type SalaryVersion={month:string;amount:number|null;fee:0|25}
export const validMonth=(m:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)&&m>='2026-12'&&m<='2199-12'
export const businessToday=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Colombo'})
export function nextMonth(m:string){const [y,n]=m.split('-').map(Number);return new Date(Date.UTC(y,n,1)).toISOString().slice(0,7)}
export function salaryNumber(id:string,month:string){return 'PAYROLL-'+id+'-'+month}
export function salaryAmount(value:unknown):number|null{
 if(value===null||value===undefined||value==='')return null
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>=1e12||Math.abs(value*100-Math.round(value*100))>0.0001)throw new Error('Enter a positive monthly salary with up to two decimal places.')
 return Math.round(value*100)/100
}
export function salaryFee(value:unknown):0|25{if(value===0||value===25)return value;throw new Error('Salary transfer fee must be 0 or 25 LKR.')}
export function readPlan(value:unknown):SalaryVersion[]{
 if(!value||typeof value!=='object'||!Array.isArray((value as {versions?:unknown}).versions))return []
 const arr=(value as {versions:unknown[]}).versions
 const result=new Map<string,SalaryVersion>()
 for(const entry of arr){if(!entry||typeof entry!=='object')continue;const x=entry as Record<string,unknown>;const month=String(x.month??'');if(!validMonth(month))continue;try{result.set(month,{month,amount:salaryAmount(x.amount),fee:salaryFee(x.fee)})}catch{throw new Error('Invalid saved salary schedule. Contact a Super Admin.')}}
 return [...result.values()].sort((a,b)=>a.month.localeCompare(b.month))
}
export function versionAt(plan:SalaryVersion[],month:string){return [...plan].reverse().find(x=>x.month<=month)??null}
export function updatePlan(plan:SalaryVersion[],month:string,amount:number|null,fee:0|25){if(!validMonth(month))throw new Error('Invalid effective month.');return [...plan.filter(x=>x.month<month),{month,amount,fee}]}
export function duePayroll(id:string,plan:SalaryVersion[],current:string){
 const out:{number:string;month:string;amount:number;fee:0|25}[]=[]
 if(!plan.length||!validMonth(current))return out
 for(let m=plan[0].month,n=0;m<=current&&n<1200;m=nextMonth(m),n++){const p=versionAt(plan,m);if(p?.amount!=null)out.push({number:salaryNumber(id,m),month:m,amount:p.amount,fee:p.fee})}
 return out
}
