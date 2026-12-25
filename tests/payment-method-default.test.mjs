import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source=(name)=>readFileSync(new URL('../src/components/'+name+'.tsx',import.meta.url),'utf8')
test('new sale and reset default to bank transfer, keep cash available',()=>{
 const s=source('SalesView')
 assert.match(s,/\[method,setMethod\]=useState\('BANK TRANSFER'\)/)
 assert.match(s,/const reset=\(\)=>\{[^\n]*setMethod\('BANK TRANSFER'\)/)
 assert.match(s,/<option value="CASH">CASH<\/option>/)
 assert.match(s,/p_payment_method:method/)
})
test('VPN import and additional receipt default to bank transfer while leaving method editable',()=>{
 const v=source('VpnSaleForm'),d=source('SaleRecordDialog')
 assert.match(v,/\[paymentMethod,setPaymentMethod\]=useState\('BANK TRANSFER'\)/)
 assert.match(v,/<option value="CASH">Cash<\/option>/)
 assert.match(v,/p_payment_method:paymentMethod/)
 assert.match(d,/\[method,setMethod\]=useState\('BANK TRANSFER'\)/)
 assert.match(d,/setMethod\(e.target.value\)/)
})
