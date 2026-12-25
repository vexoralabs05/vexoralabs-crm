import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createInstallController,installPlatform} from '../src/lib/install-controller.ts'

function promptEvent(outcome='accepted',reject=false){
 let called=0
 const e=Object.assign(new Event('beforeinstallprompt',{cancelable:true}),{
  prompt:async()=>{called++;if(reject)throw Error('synthetic browser denial')},
  userChoice:Promise.resolve({outcome})
 })
 return {e,calls:()=>called}
}
test('a native prompt appears only after a real browser event, and is consumed once',async()=>{
 const target=new EventTarget(),controller=createInstallController(target,()=>false)
 assert.equal(controller.getSnapshot().mode,'help')
 assert.equal(await controller.request(),false)
 const mock=promptEvent()
 target.dispatchEvent(mock.e)
 assert.equal(mock.e.defaultPrevented,true)
 assert.equal(controller.getSnapshot().mode,'ready')
 assert.equal(await controller.request(),true)
 assert.equal(mock.calls(),1)
 assert.equal(controller.getSnapshot().mode,'requested')
 assert.equal(await controller.request(),false)
 assert.equal(mock.calls(),1)
 target.dispatchEvent(new Event('appinstalled'))
 assert.equal(controller.getSnapshot().mode,'installed')
 controller.dispose()
})
test('dismissal, browser denial and later event are handled honestly',async()=>{
 const target=new EventTarget(),controller=createInstallController(target,()=>false)
 const dismissed=promptEvent('dismissed')
 target.dispatchEvent(dismissed.e)
 assert.equal(await controller.request(),false)
 assert.equal(controller.getSnapshot().mode,'dismissed')
 assert.equal(await controller.request(),false)
 const failed=promptEvent('accepted',true)
 target.dispatchEvent(failed.e)
 assert.equal(await controller.request(),false)
 assert.equal(controller.getSnapshot().mode,'failed')
 const retry=promptEvent()
 target.dispatchEvent(retry.e)
 assert.equal(controller.getSnapshot().mode,'ready')
 assert.equal(await controller.request(),true)
 controller.dispose()
})
test('installed display mode suppresses prompts; iPad desktop UA still gets Apple instructions',()=>{
 let standalone=true
 const target=new EventTarget(),controller=createInstallController(target,()=>standalone)
 assert.deepEqual(controller.getSnapshot(),{mode:'installed',standalone:true})
 const mock=promptEvent()
 target.dispatchEvent(mock.e)
 assert.equal(mock.e.defaultPrevented,false)
 standalone=false
 controller.standaloneChanged()
 assert.equal(controller.getSnapshot().mode,'help')
 assert.equal(installPlatform('Mozilla Macintosh',5),'ios')
 assert.equal(installPlatform('Android 14',5),'android')
 assert.equal(installPlatform('Windows NT',0),'other')
 controller.dispose()
})
test('manifest has same-origin root launch and valid PNG sizes including maskable and Apple icon',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'))
 assert.equal(manifest.id,'/')
 assert.equal(manifest.scope,'/')
 assert.equal(manifest.start_url,'/')
 assert.equal(manifest.display,'standalone')
 assert.ok(manifest.name&&manifest.short_name&&manifest.theme_color)
 for(const [name,size] of [['icon-192.png',192],['icon-512.png',512],['icon-maskable-512.png',512],['apple-touch-icon.png',180]]){
  const png=readFileSync(new URL('../public/icons/'+name,import.meta.url))
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert.equal(png.readUInt32BE(16),size)
  assert.equal(png.readUInt32BE(20),size)
 }
 assert.ok(manifest.icons.some(x=>x.purpose==='maskable'&&x.sizes==='512x512'))
 assert.ok(manifest.icons.some(x=>x.purpose==='any'&&x.sizes==='192x192'))
 assert.ok(manifest.icons.some(x=>x.purpose==='any'&&x.sizes==='512x512'))
})
