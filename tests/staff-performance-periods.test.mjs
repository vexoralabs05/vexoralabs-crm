import test from 'node:test'
import assert from 'node:assert/strict'
import {dailyCoverage,dailyBucketTracked,validStaffPeriod,monthEnd,periodSpan,shiftDay} from '../src/components/staffPerformancePeriods.ts'
test('all days before deployment are unavailable rather than zero',()=>{
 assert.deepEqual(dailyCoverage('2026-11-01','2026-11-30','2026-12-24','2026-12-25'),{available:false,firstCovered:null,trackedDays:0,partial:false})
 assert.equal(dailyBucketTracked('2026-12-23','2026-12-24','2026-12-25'),false)
})
test('month-to-date begins coverage on first partial deployment day',()=>{
 assert.deepEqual(dailyCoverage('2026-12-01','2026-12-25','2026-12-24','2026-12-25'),{available:true,firstCovered:'2026-12-24',trackedDays:2,partial:true})
 assert.equal(dailyBucketTracked('2026-12-24','2026-12-24','2026-12-25'),true)
 assert.equal(dailyBucketTracked('2026-12-26','2026-12-24','2026-12-25'),false)
})
test('fully tracked previous dates are complete, current day remains partial',()=>{
 assert.equal(dailyCoverage('2026-12-25','2026-12-27','2026-12-24','2026-12-28').partial,false)
 assert.equal(dailyCoverage('2026-12-28','2026-12-28','2026-12-24','2026-12-28').partial,true)
})
test('day validation, leap dates, max range and month boundary',()=>{
 assert.equal(monthEnd('2028-02'),'2028-02-29')
 assert.equal(shiftDay('2026-12-31',1),'2027-01-01')
 assert.equal(periodSpan('2026-12-31','2027-01-01',false),2)
 assert.equal(validStaffPeriod('2026-02-30','2026-03-01','2026-12-25',false),false)
 assert.equal(validStaffPeriod('2025-12-25','2026-12-25','2026-12-25',false),true)
 assert.equal(validStaffPeriod('2025-12-24','2026-12-25','2026-12-25',false),false)
})
