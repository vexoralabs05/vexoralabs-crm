import {test} from 'node:test'
import assert from 'node:assert/strict'
import {recordCap,validateRecord} from '../src/lib/sale-record.ts'
test('receipt and credit-note caps use gross received, not net',()=>{
 assert.equal(recordCap('payment',1000,1000,200,'PAID'),0)
 assert.equal(recordCap('refund',1000,1000,200,'PAID'),800)
 assert.equal(recordCap('payment',1000,600,200,'PARTIALLY_PAID'),400)
 assert.equal(recordCap('refund',1000,600,200,'PARTIALLY_PAID'),400)
 for(const status of ['CANCELLED','REFUNDED','DRAFT','VOIDED'])assert.equal(recordCap('refund',1000,1000,0,status),0)
 assert.equal(recordCap('payment',100.30,100.1,0,'CONFIRMED'),0.2)
})
test('record validates exact amount, date and methods without rounding invalid input',()=>{
 const day='2026-12-25'
 assert.equal(validateRecord('payment','25.50',day,'BANK TRANSFER',100,day),'')
 for(const amount of ['','0','-1','0.001','100.01','Infinity'])assert.ok(validateRecord('payment',amount,day,'CASH',100,day))
 assert.ok(validateRecord('payment','10','2026-02-30','CASH',100,day))
 assert.ok(validateRecord('payment','10','2026-12-26','CASH',100,day))
 assert.ok(validateRecord('payment','10',day,'INVALID',100,day))
 assert.ok(validateRecord('refund','10','2026-12-01','',100,day,'2026-12-02'))
 assert.ok(validateRecord('refund','10',day,'',100,day))
 assert.equal(validateRecord('refund','10',day,'',100,day,'2026-12-02'),'')
})
