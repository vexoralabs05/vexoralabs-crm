import assert from 'node:assert/strict'
import test from 'node:test'
import {dailyOverviewRows,miniTrendPoints} from '../src/lib/overview-daily.ts'
test('daily history uses separate accounting and receipt dates, defaults and exact figures',()=>{
 const orders=[{order_date:'2026-12-01',total_amount:160,status:'PAID'}]
 const expenses=[{expense_date:'2026-12-02',amount:50,payment_status:'PAID',transfer_fee:25}]
 const events=[{occurred_on:'2026-12-02',amount:160,event_type:'PAYMENT_RECEIVED'},{occurred_on:'2026-12-02',amount:50,event_type:'EXPENSE_PAID',expense_transfer_fee:25}]
 const rows=dailyOverviewRows(orders,expenses,[],events,'2026-12-01','2026-12-02')
 assert.equal(rows.length,2)
 assert.deepEqual([rows[0].Sales,rows[0].Received,rows[0].Profit],[160,0,160])
 assert.deepEqual([rows[1].Sales,rows[1].Expenses,rows[1].Received,rows[1].Paid,rows[1].Profit,rows[1].NetCash],[0,75,160,75,-75,85])
})
test('daily series stops at report cutoff; empty days explicit and no future fabricated values',()=>{
 const rows=dailyOverviewRows([],[],[],[],'2026-02-01','2026-02-03')
 assert.equal(rows.length,3);assert.equal(rows.at(-1).date,'2026-02-03');assert.equal(rows[1].Sales,0)
 assert.equal(dailyOverviewRows([],[],[],[],'invalid','2026-02-03').length,0)
})
test('sparkline handles flat, signed and insufficient series without invalid coordinates',()=>{
 assert.equal(miniTrendPoints([0,0]),'0.00,12.00 100.00,12.00')
 assert.equal(miniTrendPoints([-5,5]),'0.00,22.00 100.00,2.00')
 assert.equal(miniTrendPoints([9]),'');assert.equal(miniTrendPoints([0,NaN]),'')
})
