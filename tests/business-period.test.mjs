import test from 'node:test'
import assert from 'node:assert/strict'
import {businessPeriod,colomboDay,millisecondsToBusinessMidnight,selectBusinessMonth,shiftBusinessMonth,lastBusinessDay} from '../src/lib/business-period.ts'
import {periodSummary,projectedFunds} from '../src/lib/overview-finance.ts'

test('Colombo midnight auto-rolls a followed month before UTC midnight',()=>{
 const before=new Date('2026-12-31T18:29:59.900Z'),after=new Date('2026-12-31T18:30:00Z')
 assert.equal(colomboDay(before),'2026-12-31')
 assert.equal(colomboDay(after),'2027-01-01')
 assert.equal(businessPeriod(colomboDay(before),null).month,'2026-12')
 const p=businessPeriod(colomboDay(after),null)
 assert.deepEqual([p.month,p.start,p.through,p.endExclusive,p.nextMonth,p.followsCurrent],['2027-01','2027-01-01','2027-01-01','2027-01-02','2027-02-01',true])
 assert.equal(millisecondsToBusinessMidnight(before),125)
})
test('pinned historical month remains pinned on rollover and can be explicitly unpinned',()=>{
 const pin=selectBusinessMonth('2026-11','2026-12-31')
 assert.equal(pin,'2026-11')
 for(const day of ['2026-12-31','2027-01-01','2027-02-01']){
  const p=businessPeriod(day,pin)
  assert.deepEqual([p.month,p.start,p.through,p.endExclusive,p.followsCurrent],['2026-11','2026-11-01','2026-11-30','2026-12-01',false])
 }
 assert.equal(selectBusinessMonth('', '2027-02-01'),null)
 assert.equal(selectBusinessMonth('2027-02','2027-02-01'),null)
 assert.equal(selectBusinessMonth('2027-03','2027-02-01'),undefined)
 assert.equal(selectBusinessMonth('2026-13','2027-02-01'),undefined)
})
test('leap dates, year shifts and inclusive end vs exclusive cutoff',()=>{
 assert.equal(lastBusinessDay('2028-02'),'2028-02-29')
 assert.equal(lastBusinessDay('2027-02'),'2027-02-28')
 assert.equal(shiftBusinessMonth('2027-01',-1),'2026-12')
 const p=businessPeriod('2028-02-02',null)
 assert.equal(p.through,'2028-02-02')
 assert.equal(p.nextMonth,'2028-03-01') // full ledger list and VPN expiry month
 assert.equal(p.endExclusive,'2028-02-03') // actual financial report cutoff
})
test('order, expense, cash and refund date bases remain separate across year rollover',()=>{
 const orders=[{order_date:'2026-12-31',total_amount:500,status:'PAID'},{order_date:'2027-01-01',total_amount:300,status:'PAID'},{order_date:'2027-01-01',total_amount:900,status:'CANCELLED'},{order_date:'2027-01-02',total_amount:200,status:'CONFIRMED'}]
 const expenses=[{expense_date:'2026-12-31',amount:100,payment_status:'PAID',transfer_fee:25},{expense_date:'2027-01-01',amount:50,payment_status:'UNPAID',transfer_fee:0},{expense_date:'2027-01-01',amount:999,payment_status:'VOIDED'}]
 const refunds=[{refund_date:'2027-01-01',amount:20,status:'COMPLETED'},{refund_date:'2027-01-01',amount:999,status:'PENDING'}]
 const events=[{occurred_on:'2027-01-01',event_type:'PAYMENT_RECEIVED',amount:500},{occurred_on:'2027-01-01',event_type:'EXPENSE_PAID',amount:100,expense_transfer_fee:25},{occurred_on:'2027-01-01',event_type:'REFUND',amount:20}]
 const current=businessPeriod('2027-01-01',null),past=businessPeriod('2027-01-01','2026-12')
 const jan=periodSummary(orders,expenses,refunds,events,current.start,current.through),dec=periodSummary(orders,expenses,refunds,events,past.start,past.through)
 assert.deepEqual([jan.booked,jan.accrued,jan.refunds,jan.profit,jan.cashIn,jan.cashOut,jan.cashNet],[300,50,20,230,500,145,355])
 assert.deepEqual([dec.booked,dec.accrued,dec.profit,dec.cashIn],[500,125,375,0])
 assert.equal(projectedFunds({opening_date:'2026-12-01',opening_amount:1000,bank_as_of:'2027-01-01',bank_balance:null,prior_result:null},events,current.today),1355)
})
