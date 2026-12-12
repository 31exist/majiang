// 直接运行首页Options API方法，用可控时钟验证真实异步展示顺序；不启动微信或UI。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, 'index.vue'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1]
  .replace(/^import .*;\s*$/gm, '').replace('export default', 'globalThis.component =');
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
const settle = async () => { for(let i=0;i<6;i++) await Promise.resolve(); };
function fixture(getStats, check = () => Promise.resolve()) {
  let now=0,sequence=0;const timers=new Map();
  const ctx={MIN_RECORD_DATE:'2026-01-01',today:()=> '2026-12-12',STATS_RANGE_TAGS:[],formatRangeDate:value=>value,isNewUserPreview:()=>false,
    getSnapshotStats:getStats,refreshRecordSnapshot:check,console:{warn(){}},uni:{stopPullDownRefresh(){}},
    setTimeout:(fn,delay)=>{const id=++sequence;timers.set(id,{fn,at:now+delay});return id;},clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(source,ctx);
  const page=ctx.component.data();for(const [name,fn] of Object.entries(ctx.component.methods)) page[name]=fn.bind(page);
  page.homeVisible=true;page.stopRedHint=()=>{};page.hideBlessing=()=>{};
  return {page,timers,hide:()=>ctx.component.onHide.call(page),unload:()=>ctx.component.onUnload.call(page),advance(ms){now+=ms;for(const [id,t]of [...timers])if(t.at<=now){timers.delete(id);t.fn();}}};
}
(async()=>{
  const fast=fixture(async()=>({total:0,month:0,year:0}));const task=fast.page.refresh();assert.equal(fast.page.loading,false);await task;fast.advance(500);assert.equal(fast.page.loading,false);assert.equal(fast.page.hasStats,true);assert.equal(fast.page.stats.total,0);assert.equal(fast.timers.size,0);
  const wait=deferred(),slow=fixture(()=>wait.promise);const slowTask=slow.page.refresh();slow.advance(399);assert.equal(slow.page.loading,false);slow.advance(1);assert.equal(slow.page.loading,true);wait.resolve({total:123,month:0,year:123});await slowTask;assert.equal(slow.page.loading,false);assert.equal(slow.page.stats.total,123);
  const remote=deferred();let reads=0;const warm=fixture(async()=>({total:++reads===1?10:20,month:0,year:0}),()=>remote.promise);warm.page.hasStats=true;warm.page.stats.total=10;const warmTask=warm.page.refresh(true);await settle();warm.advance(1000);assert.equal(warm.page.loading,false);assert.equal(warm.page.stats.total,10);remote.resolve();await warmTask;assert.equal(warm.page.stats.total,20);
  const failure=deferred(),failed=fixture(()=>failure.promise);const failedTask=failed.page.refresh();failed.advance(400);failure.reject(Error('offline'));await failedTask;assert.equal(failed.page.hasStats,false);assert.equal(failed.page.error,true);assert.equal(failed.page.loading,false);assert.equal(failed.timers.size,0);
  const a=deferred(),b=deferred();let n=0;const race=fixture(()=>++n===1?a.promise:b.promise);const old=race.page.refresh();race.advance(100);const current=race.page.refresh();a.resolve({total:999});await old;assert.equal(race.page.hasStats,false);race.advance(400);assert.equal(race.page.loading,true);b.resolve({total:30});await current;assert.equal(race.page.stats.total,30);assert.equal(race.page.loading,false);
  const hiddenWait=deferred(),hidden=fixture(()=>hiddenWait.promise);const hiddenTask=hidden.page.refresh();hidden.hide();hidden.advance(1000);assert.equal(hidden.page.loading,false);assert.equal(hidden.timers.size,0);hiddenWait.resolve({total:1});await hiddenTask;
  const unloadedWait=deferred(),unloaded=fixture(()=>unloadedWait.promise);const unloadedTask=unloaded.page.refresh();unloaded.unload();unloaded.advance(1000);unloadedWait.resolve({total:99});await unloadedTask;assert.equal(unloaded.page.hasStats,false);assert.equal(unloaded.page.loading,false);assert.equal(unloaded.timers.size,0);
  console.log('PASS 首页加载：400ms延迟、快速缓存/真实0、后台check保留金额、失败、旧响应竞争及离页计时器清理。');
})().catch(e=>{console.error(e);process.exitCode=1;});
