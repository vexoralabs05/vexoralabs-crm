import test from 'node:test'
import assert from 'node:assert/strict'
import {filterJournal,journalEventOptions,reportMoney} from '../src/lib/report-readability.ts'
import {financeSummary,financeComposition} from '../src/components/finance-charts.ts'

const rows=[
 {occurred_on:'2027-01-01',event_type:'SALE',event_key:'SALE:a',description:'Invoice test',source_table:'orders',amount:400,direction:'IN'},
 {occurred_on:'2027-01-02',event_type:'PAYMENT_RECEIVED',event_key:'PAYMENT_RECEIVED:a',description:'Receipt test',source_table:'payments',amount:300,direction:'IN'},
 {occurred_on:'2027-01-02',event_type:'EXPENSE_ACCRUED',event_key:'EXPENSE_ACCRUED:a',description:'Expense test',source_table:'expenses',amount:100,direction:'OUT',expense_transfer_fee:25},
 {occurred_on:'2027-01-03',event_type:'EXPENSE_PAID',event_key:'EXPENSE_PAID:a',description:'Expense payment test',source_table:'expenses',amount:100,direction:'OUT',expense_transfer_fee:25},
 {occurred_on:'2027-01-04',event_type:'REFUND',event_key:'REFUND:a',description:'Refund test',source_table:'refunds',amount:20,direction:'OUT'},
 {occurred_on:'2026-12-31',event_type:'PAYMENT_RECEIVED',event_key:'PAYMENT_RECEIVED:old',description:'Old receipt test',source_table:'payments',amount:99,direction:'IN'},
 {occurred_on:'2027-01-05',event_type:'SALE',event_key:'SALE:future',description:'Later order',source_table:'orders',amount:99,direction:'IN'}
]
test('metric drill-through keeps the exact shared month and cutoff',()=>{
 assert.deepEqual(filterJournal(rows,'2027-01-01','2027-01-04','PAYMENT_RECEIVED','').map(x=>x.event_key),['PAYMENT_RECEIVED:a'])
 assert.deepEqual(filterJournal(rows,'2027-01-01','2027-01-04','REFUND','test').map(x=>x.event_key),['REFUND:a'])
 assert.equal(filterJournal(rows,'2027-01-01','2027-01-04','SALE','later').length,0)
 assert.equal(filterJournal(rows,'2027-01-01','2027-01-04','ALL','').length,5)
 assert.deepEqual(filterJournal(rows,'2027-01-01','2027-01-04','CASH_PAID','').map(x=>x.event_key),['EXPENSE_PAID:a','REFUND:a'])
 assert.ok(journalEventOptions([]).includes('CASH_PAID'))
 assert.ok(journalEventOptions([]).includes('REFUND'))
})
test('financial summary and chart math are not changed by journal filters',()=>{
 const period=filterJournal(rows,'2027-01-01','2027-01-04','ALL','')
 const summary=financeSummary(period)
 assert.deepEqual([summary.revenue,summary.expenses,summary.refunds,summary.profit,summary.cashIn,summary.cashOut,summary.netCash],[400,125,20,255,300,145,155])
 assert.equal(financeComposition(summary.revenue,summary.expenseBase,summary.expenseFees,summary.refunds,'Recorded result').net,255)
 assert.equal(financeComposition(summary.cashIn,summary.paidBase,summary.paidFees,summary.refunds,'Cash movement').net,155)
 assert.equal(filterJournal(period,'2027-01-01','2027-01-04','REFUND','').length,1)
 assert.equal(financeSummary(period).profit,255)
})
test('missing record data is visually distinct from a recorded zero and loss',()=>{
 const money=n=>'LKR '+n
 assert.equal(reportMoney(0,false,money),'—')
 assert.equal(reportMoney(0,true,money),'LKR 0')
 assert.equal(reportMoney(-20,true,money),'LKR -20')
})
