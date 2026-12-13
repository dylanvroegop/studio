const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const {generateKeyPairSync,randomUUID,sign}=require('node:crypto');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'commonjs',moduleResolution:'node'}});
function fixture(){
 const rows=new Map();
 const db={collection:name=>({doc:id=>({id,key:name+'/'+id,create:async v=>rows.set(name+'/'+id,v)})}),
 runTransaction:async fn=>fn({get:async ref=>({data:()=>rows.get(ref.key),get:k=>rows.get(ref.key)?.[k]}),set:(r,v)=>rows.set(r.key,v),update:(r,v)=>rows.set(r.key,{...rows.get(r.key),...v})})};
 const mod={exports:{}},deps={'server-only':{},'node:crypto':require('node:crypto'),'@/firebase/admin':{initFirebaseAdmin:()=>({firestore:db})},'./proof':require('../src/lib/widgets/proof')};
 const js=ts.transpileModule(fs.readFileSync('src/lib/widgets/devices.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('module','exports','require',js)(mod,mod.exports,n=>deps[n]);
 return {api:mod.exports,rows};
}
function key(){const k=generateKeyPairSync('ec',{namedCurve:'prime256v1'});return {priv:k.privateKey,pub:k.publicKey.export({type:'spki',format:'der'}).toString('base64')}}
function request(id,priv){
 const at=Date.now(),nonce=randomUUID(),sig=sign('sha256',Buffer.from(['calvora-widgets-v1','GET','/api/widgets/snapshot',id,at,nonce].join('\n')),priv);
 return new Request('https://example.test/api/widgets/snapshot',{headers:{'x-device':id,'x-time':String(at),'x-nonce':nonce,'x-proof':sig.toString('base64')}});
}
test('eenmalige koppeling, idempotente retry, replay, eigen rechten en intrekking',async()=>{
 const {api}=fixture(),a=key(),b=key();
 const {code}=await api.createPairCode('dylan');
 const {id}=await api.redeem(code,a.pub,'Telefoon');
 assert.equal((await api.redeem(code,a.pub,'Telefoon')).id,id);
 await assert.rejects(api.redeem(code,b.pub,'Ander toestel'),e=>e.status===401);
 const req=request(id,a.priv);assert.equal(await api.deviceOwner(req),'dylan');
 await assert.rejects(api.deviceOwner(req),e=>e.status===429);
 await assert.rejects(api.deviceOwner(request(id,b.priv)),e=>e.status===403);
 await assert.rejects(api.revoke('ander-account',id),e=>e.status===404);
 await api.revoke('dylan',id);await assert.rejects(api.deviceOwner(request(id,a.priv)),e=>e.status===401);
});
test('verlopen code en verlopen toestel geven geen toegang',async()=>{
 const {api,rows}=fixture(),a=key(),first=await api.createPairCode('owner');
 for(const v of rows.values())v.expires=0;
 await assert.rejects(api.redeem(first.code,a.pub,'Fold'),e=>e.status===401);
 const next=await api.createPairCode('owner'),{id}=await api.redeem(next.code,a.pub,'Fold');
 rows.get('widget_devices/'+id).expires=0;
 await assert.rejects(api.deviceOwner(request(id,a.priv)),e=>e.status===401);
});