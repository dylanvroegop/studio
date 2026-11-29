const test=require('node:test'), assert=require('node:assert/strict');
const {generateKeyPairSync,sign,randomUUID}=require('node:crypto');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'commonjs',moduleResolution:'node'}});
const {validProof}=require('../src/lib/widgets/proof');
test('apparaatbewijs vereist de juiste sleutel, tijd, nonce en bestemming',()=>{
  const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const pub=key.publicKey.export({type:'spki',format:'der'}).toString('base64');
  const now=Date.now(),nonce=randomUUID(),id='device';
  const sig=sign('sha256',Buffer.from(['calvora-widgets-v1','GET','/api/widgets/snapshot',id,now,nonce].join('\n')),key.privateKey).toString('base64');
  assert(validProof(pub,id,now,nonce,sig,now));assert(!validProof(pub,id,now,nonce,sig,now+90001));
  assert(!validProof(pub,'another',now,nonce,sig,now));assert(!validProof(pub,id,now,randomUUID(),sig,now));
});
