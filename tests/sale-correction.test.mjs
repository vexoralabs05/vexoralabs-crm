import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateSaleCorrection} from '../src/lib/sale-correction.ts'
const base={kind:'amount',orderNumber:'VX-01',confirmation:'VX-01',reason:'Wrong total',total:'160.00',received:'160',correctReceipt:false,priorReceived:160,receiptCount:1}
test('exact typed order number and nonempty correction reason precede deletion or amount edit',()=>{
 assert.equal(validateSaleCorrection(base),undefined)
 assert.match(validateSaleCorrection({...base,kind:'delete',confirmation:'VX-02'}),/exact order/)
 assert.match(validateSaleCorrection({...base,reason:' '}),/reason/)
})
test('corrected sale must preserve actual receipt unless explicitly selected',()=>{
 assert.match(validateSaleCorrection({...base,total:'159'}),/cannot exceed/)
 assert.equal(validateSaleCorrection({...base,total:'159',correctReceipt:true,received:'159'}),undefined)
 assert.equal(validateSaleCorrection({...base,correctReceipt:true,received:'0'}),undefined)
 assert.match(validateSaleCorrection({...base,correctReceipt:true,received:'161'}),/cannot exceed/)
 assert.match(validateSaleCorrection({...base,correctReceipt:true,receiptCount:2}),/single existing/)
 assert.match(validateSaleCorrection({...base,total:'20.001'}),/two decimals/)
})
test('owner UI passes optimistic snapshot, exact identity and separate receipt amount to correction RPCs',()=>{
 const view=readFileSync(new URL('../src/components/SalesView.tsx',import.meta.url),'utf8')
 const dialog=readFileSync(new URL('../src/components/SaleCorrectionDialog.tsx',import.meta.url),'utf8')
 assert.match(view,/isSuperAdmin&&canViewFinance&&!!o\.updated_at/)
 assert.match(view,/p_expected_updated_at:o\.updated_at/)
 assert.match(view,/rpc\('crm_delete_erroneous_sale',args\)/)
 assert.match(view,/rpc\('crm_correct_sale_amount',\{\.\.\.args,p_new_total:newTotal,p_new_received:newReceipt\}\)/)
 assert.match(view,/Delete mistaken sale/)
 assert.match(view,/Correct amounts/)
 assert.match(dialog,/Review deletion/)
 assert.match(dialog,/correctReceipt\?Number\(newReceived\):null/)
 assert.match(dialog,/No payment or refund will be sent/)
 assert.match(dialog,/provider import history and Canva entitlement/)
})
