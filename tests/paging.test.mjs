import test from 'node:test'
import assert from 'node:assert/strict'
import { allPages, linkedPages } from '../src/lib/paging.ts'

test('all numbered records, including more than one thousand, are returned', async () => {
 const rows=Array.from({length:1201},(_,i)=>({id:i+1}))
 const result=await allPages(async(from,to)=>({data:rows.slice(from,to+1),error:null}))
 assert.equal(result.length,1201)
 assert.equal(result[1200].id,1201)
})

test('linked batches deduplicate identifiers and do not silently truncate', async () => {
 const ids=Array.from({length:205},(_,i)=>String(i))
 let calls=0
 const result=await linkedPages([...ids,ids[0]],async(keys,from,to)=>{
  calls++
  return {data:keys.slice(from,to+1),error:null}
 })
 assert.equal(calls,3)
 assert.deepEqual(result,ids)
})

test('a failed later page never returns misleading partial totals', async () => {
 await assert.rejects(()=>allPages(async(from)=>from===0?
  {data:Array.from({length:500},(_,i)=>i),error:null}:
  {data:null,error:{message:'failed page'}}),/failed page/)
})
