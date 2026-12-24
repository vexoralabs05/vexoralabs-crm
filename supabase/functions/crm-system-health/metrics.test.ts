import {test} from "node:test";
import assert from "node:assert/strict";
import {aggregateCpu,parseMetrics,deriveMetrics,assess,emptyMetrics,hasMetrics} from "./metrics.ts";
const ref="primaryproject";
const tags='supabase_project_ref="primaryproject",supabase_identifier="primaryproject"';
const node=(name:string,value:number,extra="")=>name+"{"+tags+',service_type="db"'+extra+"} "+value;
const pg=(name:string,value:number,extra=',server="localhost:5432"')=>name+"{"+tags+',service_type="postgresql"'+extra+"} "+value;
function fixture(after=false){
  return [
    node("node_memory_MemTotal_bytes",1000),
    node("node_memory_MemAvailable_bytes",300),
    node("node_filesystem_size_bytes",2000,',device="disk1",fstype="ext4",mountpoint="/data"'),
    node("node_filesystem_avail_bytes",400,',device="disk1",fstype="ext4",mountpoint="/data"'),
    node("node_filesystem_size_bytes",9000,',device="rootdisk",fstype="ext4",mountpoint="/"'),
    node("node_filesystem_avail_bytes",0,',device="rootdisk",fstype="ext4",mountpoint="/"'),
    pg("pg_stat_database_num_backends",30),
    pg("max_connections_connection_count",100),
    pg("pg_database_size_bytes",8888,',datname="postgres"'),
    pg("pg_database_size_bytes",999999,',datname="template0"'),
    node("node_cpu_seconds_total",after?170:120,',cpu="0",mode="idle"'),
    node("node_cpu_seconds_total",after?50:40,',cpu="0",mode="user"'),
    node("node_cpu_seconds_total",after?60:20,',cpu="1",mode="idle"'),
    node("node_cpu_seconds_total",after?90:30,',cpu="1",mode="user"'),
    'unrelated_password{key="private"} 123',
  ].join("\n");
}
test("actual named metrics, primary database, designated data disk",()=>{
  const first=deriveMetrics(parseMetrics(fixture(),ref),null);
  assert.equal(first.metrics.cpuPercent,null);
  assert.deepEqual(aggregateCpu(first.cpu,"2026-01-01T00:00:00.000Z"),{totalSeconds:210,idleSeconds:140,observedAt:"2026-01-01T00:00:00.000Z",coreCount:2});
  assert.deepEqual(first.metrics.memory,{usedBytes:700,totalBytes:1000,percent:70});
  assert.deepEqual(first.metrics.disk,{usedBytes:1600,totalBytes:2000,percent:80});
  assert.deepEqual(first.metrics.connections,{used:30,max:100,percent:30});
  assert.equal(first.metrics.databaseBytes,8888);
  const second=deriveMetrics(parseMetrics(fixture(true),ref),first.cpu);
  assert.equal(second.metrics.cpuPercent,43.8);
  assert.equal(assess(second.metrics,true,false,40).status,"warning");
});
test("counter reset, identical scrape, changed CPU set unavailable",()=>{
  const prev=deriveMetrics(parseMetrics(fixture(true),ref),null);
  assert.equal(deriveMetrics(parseMetrics(fixture(),ref),prev.cpu).metrics.cpuPercent,null);
  assert.equal(deriveMetrics(parseMetrics(fixture(true),ref),prev.cpu).metrics.cpuPercent,null);
  assert.equal(deriveMetrics(parseMetrics(fixture(true).replace(/^node_cpu_seconds_total.*cpu="1",mode="user".*$/m,""),ref),prev.cpu).metrics.cpuPercent,null);
});
test("do not estimate unavailable memory, capacity or mismatched connection ratio",()=>{
  const text=[
    node("node_memory_MemTotal_bytes",1000),
    node("node_filesystem_size_bytes",500,',device="rootdisk",fstype="ext4",mountpoint="/"'),
    pg("pg_stat_database_num_backends",100),
    pg("max_connections_connection_count",100,',server="other:5432"'),
  ].join("\n");
  const {metrics}=deriveMetrics(parseMetrics(text,ref),null);
  assert.equal(metrics.memory.percent,null);
  assert.equal(metrics.disk.totalBytes,null);
  assert.equal(metrics.connections.percent,null);
  assert.equal(assess(metrics,true,false,20).status,"warning");
});
test("replica, bad labels, nonfinite values and unrelated metrics ignored",()=>{
  const text=[
    'node_memory_MemTotal_bytes{supabase_project_ref="primaryproject",supabase_identifier="replica",service_type="db"} 100',
    'node_memory_MemTotal_bytes{a="unterminated} 999',
    'node_memory_MemAvailable_bytes NaN',
    'node_memory_MemAvailable_bytes -4',
    'private_token{value="secret"} 10',
  ].join("\n");
  assert.equal(parseMetrics(text,ref).length,0);
  assert.equal(hasMetrics(emptyMetrics()),false);
  assert.equal(assess(emptyMetrics(),false,false,20).status,"unavailable");
});
test("duplicate/multiple data filesystem series fail closed rather than sum",()=>{
  const text=fixture()+"\n"+node("node_filesystem_size_bytes",9000,',device="disk2",fstype="ext4",mountpoint="/data"');
  assert.equal(deriveMetrics(parseMetrics(text,ref),null).metrics.disk.percent,null);
});
test("thresholds and stale samples are explicit",()=>{
  const m=emptyMetrics();m.cpuPercent=95;m.memory.percent=20;m.disk.percent=20;m.connections.percent=1;
  assert.equal(assess(m,true,false,20).status,"critical");
  assert.equal(assess(m,false,true,20).status,"unavailable");
  m.cpuPercent=70;
  assert.equal(assess(m,true,false,20).status,"healthy");
  assert.equal(assess(m,true,false,1600).status,"warning");
});
