const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');
function load(file, mocks = {}) {
  const filename = path.resolve(__dirname, '../', file), m = new Module(filename, module);
  m.filename = filename; m.paths = module.paths;
  m.require = name => name in mocks ? mocks[name] : require(name);
  m._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
  return m.exports;
}
const core = load('lib/proof-intent.ts');
const record = () => ({ version:3, context:'synthetic-context-a', id:'synthetic-proof-1', submissionId:'synthetic-proof-1', photoMd5:'a'.repeat(32), orderId:'synthetic-order-a', stage:'delivery', photoUri:'file:///owned/proof.png', signaturePaths:['1,2;3,4'], signedBy:'Synthetic receiver', clientCapturedAt:'2026-10-01T12:00:00.000Z', state:'pending' });
function harness() {
  let context = 'synthetic-context-a', epoch = '1', raw = '[]', sends = 0, checks = 0;
  const d = { context:()=>context, epoch:()=>epoch, read:async()=>JSON.parse(raw), write:async rows=>{ raw=JSON.stringify(rows); }, verifyFile:async()=>{}, authorize:async()=>{checks++;}, upload:async r=>{ sends++; return {success:true,proof:{submissionId:r.submissionId,orderId:r.orderId,stage:r.stage,savedAt:'2026-10-01T12:01:00.000Z',photo:{key:'synthetic/photo'},signature:{key:'synthetic/signature'}}}; } };
  return {d, queue:core.createProofQueue(d), rows:()=>JSON.parse(raw), sends:()=>sends, checks:()=>checks, switch:()=>{context='synthetic-context-b';epoch='2';}, raw:value=>{raw=JSON.stringify(value);} };
}
const png = () => { const b=Buffer.alloc(45);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(1,16);b.writeUInt32BE(1,20);b[24]=8;return b; };
test('PNG bounds accept bounded raster header and reject JPEG/SVG/size/dimensions',()=>{
  assert.equal(core.pngBounds(png().toString('base64')).width,1);
  for(const value of [Buffer.from('<svg/>').toString('base64'), Buffer.from([255,216,255]).toString('base64'), 'A'.repeat(9_000_000)]) assert.throws(()=>core.pngBounds(value));
  const b=png();b.writeUInt32BE(4096,16);b.writeUInt32BE(4096,20);assert.throws(()=>core.pngBounds(b.toString('base64')));
});
test('signature accepts numeric strokes and rejects SVG, excessive points and coordinates',()=>{
  core.validateStrokes(['1,2;3,4']);for(const p of [['<svg/>'],['1,600'],[Array(2049).fill('1,1').join(';')]]) assert.throws(()=>core.validateStrokes(p));
});
test('verified persistence precedes upload and confirmed response preserves server time',async()=>{
  const h=harness();await h.queue.enqueue(record());assert.equal(h.sends(),0);assert.equal((await h.queue.send(record().id)).state,'confirmed');assert.equal(h.rows()[0].serverReceivedAt,'2026-10-01T12:01:00.000Z');assert.equal(h.rows()[0].clientCapturedAt,record().clientCapturedAt);
});
test('file persistence failure accepts no queued record or upload',async()=>{
  const h=harness();h.d.verifyFile=async()=>{throw Error('synthetic');};await assert.rejects(h.queue.enqueue(record()));assert.deepEqual(h.rows(),[]);assert.equal(h.sends(),0);
});
test('record storage failure prevents queue acceptance',async()=>{
  const h=harness();h.d.write=async()=>{throw Error('synthetic');};await assert.rejects(h.queue.enqueue(record()));assert.equal(h.sends(),0);
});
test('silent record storage failure is caught by readback',async()=>{
  const h=harness();h.d.write=async()=>{};await assert.rejects(h.queue.enqueue(record()));assert.equal(h.sends(),0);
});
test('failure persisting attempted state prevents send',async()=>{
  const h=harness();await h.queue.enqueue(record());h.d.write=async()=>{throw Error('synthetic');};await assert.rejects(h.queue.send(record().id));assert.equal(h.sends(),0);
});
test('restart retains pending intent and original context',async()=>{
  const h=harness();await h.queue.enqueue(record());const restarted=core.createProofQueue(h.d);await restarted.send(record().id);assert.equal(h.rows()[0].state,'confirmed');assert.equal(h.sends(),1);
});
test('ambiguous upload and restart retain the same submission ID and content',async()=>{
  const h=harness();await h.queue.enqueue(record());let calls=0;h.d.upload=async()=>{calls++;throw Error('timeout');};assert.equal((await h.queue.send(record().id)).state,'attempted');await core.createProofQueue(h.d).send(record().id);assert.equal(calls,2);assert.equal(h.rows()[0].submissionId,record().submissionId);
});
test('concurrent sends have one upload',async()=>{
  const h=harness();await h.queue.enqueue(record());await Promise.all([h.queue.send(record().id),h.queue.send(record().id)]);assert.equal(h.sends(),1);
});
test('existing intent cannot be replaced by recapture or duplicate ID',async()=>{
  const h=harness();await h.queue.enqueue(record());await assert.rejects(h.queue.enqueue(record()));await assert.rejects(h.queue.enqueue({...record(),id:'synthetic-proof-2',submissionId:'synthetic-proof-2'}));assert.equal(h.rows().length,1);
});
test('wrong order or removed permission rejects before upload',async()=>{
  const h=harness();await h.queue.enqueue(record());h.d.authorize=async()=>{throw Error('denied');};assert.equal((await h.queue.send(record().id)).state,'rejected');assert.equal(h.sends(),0);
});
test('identity/context change suppresses pending replay',async()=>{
  const h=harness();await h.queue.enqueue(record());h.switch();await assert.rejects(h.queue.send(record().id));assert.equal(h.sends(),0);assert.equal(h.rows()[0].state,'pending');
});
test('context change during authorization stops before attempt or send',async()=>{
  const h=harness();await h.queue.enqueue(record());h.d.authorize=async()=>h.switch();await assert.rejects(h.queue.send(record().id));assert.equal(h.sends(),0);assert.equal(h.rows()[0].state,'pending');
});
test('late response cannot mark proof confirmed in a changed session',async()=>{
  const h=harness();await h.queue.enqueue(record());const upload=h.d.upload;h.d.upload=async r=>{const result=await upload(r);h.switch();return result;};await assert.rejects(h.queue.send(record().id));assert.equal(h.rows()[0].state,'attempted');
});
test('mismatched confirmation remains uncertain with original intent',async()=>{
  const h=harness();await h.queue.enqueue(record());let calls=0;h.d.upload=async()=>{calls++;return {success:true,proof:{orderId:'foreign'}};};await h.queue.send(record().id);await h.queue.send(record().id);assert.equal(calls,2);assert.equal(h.rows()[0].state,'attempted');
});
test('legacy unbound records cannot be sent or assigned current ownership',async()=>{
  const h=harness();h.raw([{...record(),version:2,context:undefined}]);await assert.rejects(h.queue.send(record().id));assert.equal(h.sends(),0);
});
test('native persistence adapter verifies file readback and rejects transient URI',async()=>{
  const files=new Map();let fail=false;
  const native={documentDirectory:'file:///owned/',EncodingType:{Base64:'base64'},makeDirectoryAsync:async()=>{},getInfoAsync:async uri=>files.has(uri)?{exists:true,isDirectory:false,size:Buffer.from(files.get(uri),'base64').length}:{exists:false},writeAsStringAsync:async(uri,value)=>{if(fail)throw Error('synthetic');files.set(uri,value);},readAsStringAsync:async uri=>files.get(uri)};
  const adapter=load('lib/proof-storage.ts',{'expo-file-system/legacy':native,'expo-secure-store':{},'react-native':{Platform:{OS:'android'}},'./api':{api:{}},'./auth':{authContext:()=>record().context,authEpoch:()=> '1',getUser:async()=>({})},'./proof-intent':core});
  const uri=await adapter.persistProofPng(png().toString('base64'),'1');await adapter.verifyProofFile(uri);await assert.rejects(adapter.verifyProofFile('file:///cache/camera.png'));
  fail=true;await assert.rejects(adapter.persistProofPng(png().toString('base64'),'1'));
});
test('actual native adapter uses server-authorized stage and rejects wrong order, denied actor/permission or capability',async()=>{
  for (const invalid of [null,'order','actor','permission','capability']) {
    const secure=new Map(), files=new Map();let posts=0;
    const native={documentDirectory:'file:///owned/',EncodingType:{Base64:'base64'},makeDirectoryAsync:async()=>{},getInfoAsync:async uri=>files.has(uri)?{exists:true,isDirectory:false,size:45,md5:'a'.repeat(32)}:{exists:false},writeAsStringAsync:async(uri,value)=>files.set(uri,value),readAsStringAsync:async uri=>files.get(uri)};
    const adapter=load('lib/proof-storage.ts',{'expo-file-system/legacy':native,'expo-secure-store':{getItemAsync:async k=>secure.get(k),setItemAsync:async(k,v)=>secure.set(k,v)},'react-native':{Platform:{OS:'android'}},'./api':{api:{get:async url=>url.endsWith('proof-submission-capability')?{data:{contract:invalid==='capability'?'legacy':'proof-submission-v1'}}:({data:{orderId:invalid==='order'?'foreign':record().orderId,proofStages:['actor','permission'].includes(invalid)?[]:['delivery']}}),post:async()=>{posts++;throw Error('synthetic timeout');}}},'./auth':{authContext:()=>record().context,authEpoch:()=> '1',getUser:async()=>({id:'synthetic-user',permissionCodes:invalid==='permission'?[]:['shipment.update']})},'./proof-intent':core});
    const uri=await adapter.persistProofPng(png().toString('base64'),'1');
    const original=global.FormData;global.FormData=class {append(){}};
    try {
      await adapter.proofQueue.enqueue({...record(),photoUri:uri});
      const result=await adapter.proofQueue.send(record().id);
      assert.equal(result.state,invalid?'rejected':'attempted');assert.equal(posts,invalid?0:1);
      const restarted=load('lib/proof-storage.ts',{'expo-file-system/legacy':native,'expo-secure-store':{getItemAsync:async k=>secure.get(k)},'react-native':{Platform:{OS:'android'}},'./api':{api:{}},'./auth':{authContext:()=>record().context,authEpoch:()=> '1',getUser:async()=>({})},'./proof-intent':core});
      assert.equal((await restarted.readProofs())[0].state,result.state);
    } finally {global.FormData=original;}
  }
});
test('actual HTTP interceptor refuses proof context mismatch and never retries uncertain proof POST',async()=>{
  let before,failed,retries=0;
  const api={interceptors:{request:{use:f=>before=f},response:{use:(_ok,f)=>failed=f}},request:async()=>{retries++;}};
  load('lib/api.ts',{'./cash-intent':{cashContext:()=>record().context,assertCashToken(){}},axios:{default:{create:()=>api}},'expo-constants':{},'react-native':{Platform:{OS:'web'}},'./auth':{getToken:async()=> 'synthetic-token',getUser:async()=>({}),getRefreshToken:async()=>{retries++;},authContext:()=>record().context,authEpoch:()=> '1',logout:async()=>{retries++;},setAuthSession:async()=>{retries++;}}});
  await assert.rejects(before({url:'/api/orders/a/proofs',headers:{},proofContext:'foreign',_sessionEpoch:'1'}));
  const config=await before({url:'/api/orders/a/proofs',headers:{},proofContext:record().context,_sessionEpoch:'1'});
  const error={config,response:{status:401}};await assert.rejects(failed(error));assert.equal(retries,0);
});
test('attempted pre-idempotency records remain quarantined even in original context',async()=>{
  const h=harness();h.raw([{...record(),submissionId:undefined,photoMd5:undefined,state:'attempted'}]);
  await h.queue.send(record().id);assert.equal(h.sends(),0);assert.equal(h.rows()[0].state,'attempted');
});
test('retry revalidates authorization and preserves uncertain state when revoked',async()=>{
  const h=harness();await h.queue.enqueue(record());h.d.upload=async()=>{throw Error('synthetic timeout');};await h.queue.send(record().id);
  let calls=0;h.d.upload=async()=>{calls++;};h.d.authorize=async()=>{throw Error('revoked');};await h.queue.send(record().id);
  assert.equal(calls,0);assert.equal(h.rows()[0].state,'attempted');
});
test('changed local file prevents retry without changing immutable payload',async()=>{
  const h=harness();await h.queue.enqueue(record());h.d.upload=async()=>{throw Error('timeout');};await h.queue.send(record().id);
  h.d.verifyFile=async (_uri,hash)=>{assert.equal(hash,record().photoMd5);throw Error('modified');};let calls=0;h.d.upload=async()=>{calls++;};await h.queue.send(record().id);assert.equal(calls,0);assert.equal(h.rows()[0].submissionId,record().submissionId);
});
test('a preflight rejection may be explicitly retried only with the same authorized intent',async()=>{
  const h=harness();await h.queue.enqueue(record());h.d.authorize=async()=>{throw Error('offline');};await h.queue.send(record().id);assert.equal(h.rows()[0].state,'rejected');
  h.d.authorize=async()=>{};await h.queue.send(record().id);assert.equal(h.rows()[0].state,'confirmed');assert.equal(h.sends(),1);
});
