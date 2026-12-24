import test from 'node:test'
import assert from 'node:assert/strict'
import {matchesRecord,orderBalance,unpaidStatus,exportScope} from '../src/lib/record-discovery.ts'
import {makeXlsx} from '../src/lib/export-xlsx.ts'
test('scoped discovery matches order ID, customer code/name, email, normalized phone and plan words literally',()=>{
 const fields=['VX-A712','CUS-K99','Ada Test','+94 77-123-4567','ada@example.invalid','Singapore VPN 100 GB']
 for(const query of ['vx-a712','cus-k99','ada test','ada@example.invalid','077-123-4567'.slice(1),'VPN 100','+94 771234567'])assert.ok(matchesRecord(query,fields),query)
 assert.equal(matchesRecord('ignore,or(*)',fields),false)
 assert.equal(matchesRecord('unknown',fields),false)
 assert.equal(matchesRecord('',fields),true)
})
test('credit note scope keeps gross receipts for outstanding, closed orders excluded',()=>{
 assert.equal(orderBalance(500,300,'PARTIALLY_PAID'),200)
 assert.equal(orderBalance(500,500,'PAID'),0)
 assert.equal(orderBalance(500,300,'REFUNDED'),0)
 assert.equal(orderBalance(500,0,'CANCELLED'),0)
 assert.ok(['CONFIRMED','PENDING','PARTIALLY_PAID'].every(unpaidStatus))
 assert.equal(unpaidStatus('REFUNDED'),false)
 assert.equal(unpaidStatus('PAID'),false)
 assert.equal(exportScope('All dates',51,'Order date'),'51 matching records · All dates · Order date')
})
test('full matching workbook preserves all 101 rows, leading zero and formula-like text as literal cells',()=>{
 const rows=Array.from({length:101},(_,i)=>['R'+i,'0771234567',i===100?'=HYPERLINK("https://example.invalid","test")':'normal',i])
 const workbook=makeXlsx('Records',['ID','Phone','Label','Amount'],rows)
 const view=new DataView(workbook.buffer,workbook.byteOffset,workbook.byteLength)
 const decoder=new TextDecoder();let at=0;let worksheet=''
 while(at+30<=workbook.length&&view.getUint32(at,true)===0x04034b50){
  const size=view.getUint32(at+18,true),nameLen=view.getUint16(at+26,true),extra=view.getUint16(at+28,true)
  const name=decoder.decode(workbook.slice(at+30,at+30+nameLen)),start=at+30+nameLen+extra
  if(name==='xl/worksheets/sheet1.xml')worksheet=decoder.decode(workbook.slice(start,start+size))
  at=start+size
 }
 assert.ok(worksheet)
 assert.equal((worksheet.match(/<row /g)||[]).length,102)
 assert.ok(worksheet.includes('R100'))
 assert.ok(worksheet.includes('0771234567'))
 assert.ok(worksheet.includes('=HYPERLINK'))
 assert.ok(!/<f[ >]/.test(worksheet))
})
