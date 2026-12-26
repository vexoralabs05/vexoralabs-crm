import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {saleRevealScope,prioritizeSavedSale} from '../src/lib/sale-refresh.ts'

test('new sale from unpaid scope reveals paid orders without global period change',()=>{
 assert.equal(saleRevealScope('unpaid','2026-12','2026-12-26'),'all')
 assert.equal(saleRevealScope('month','2026-12','2026-12-26'),'month')
})
test('sale outside selected reporting month appears in local all-date scope',()=>{
 assert.equal(saleRevealScope('month','2026-12','2026-11-30'),'all')
 assert.equal(saleRevealScope('all','2026-12','2026-11-30'),'all')
})
test('pin exact saved order on page one without changing other rows or original array',()=>{
 const rows=Array.from({length:105},(_,i)=>({order_number:'VX-'+i,order_date:'2026-12-26'}))
 const result=prioritizeSavedSale(rows,'VX-95')
 assert.equal(result.slice(0,50)[0],rows[95])
 assert.deepEqual(result.slice(1),rows.filter(r=>r!==rows[95]))
 assert.equal(rows[0].order_number,'VX-0')
 assert.equal(prioritizeSavedSale(rows,'missing'),rows)
 assert.equal(prioritizeSavedSale(rows,''),rows)
})
test('VPN imported order uses stored date, not browser today; unknown date reveals all dates',()=>{
 assert.equal(saleRevealScope('month','2027-01','2026-12-31'),'all')
 assert.equal(saleRevealScope('month','2027-01','2027-01-01'),'month')
 assert.equal(saleRevealScope('month','2027-01',''),'all')
 const view=readFileSync(new URL('../src/components/SalesView.tsx',import.meta.url),'utf8')
 const vpn=readFileSync(new URL('../src/components/VpnSaleForm.tsx',import.meta.url),'utf8')
 assert.match(view,/\.select\('order_date'\)\.eq\('order_number',orderNumber\)\.maybeSingle\(\)/)
 assert.match(vpn,/onImported\?\.\(parsed\.orderId\.trim\(\)\)/)
 assert.match(view,/await revealSavedOrder\(orderNumber,orderDate\)/)
 assert.match(view,/await revealSavedOrder\(savedOrder,saleDate\)/)
})
