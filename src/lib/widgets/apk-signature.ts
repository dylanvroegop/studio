import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,sign,X509Certificate} from 'node:crypto';

// DER encoding used only to issue the self-signed Android app certificate.
// Private key generation and all signatures are performed by Node's OpenSSL.
const concat = (...xs:Buffer[])=>Buffer.concat(xs);
function der(tag:number,bytes:Buffer):Buffer{
  let n=bytes.length;const size:number[]=[];
  if(n<128)size.push(n);
  else{while(n){size.unshift(n&255);n>>>=8}size.unshift(128|size.length)}
  return concat(Buffer.from([tag,...size]),bytes);
}
const seq=(...xs:Buffer[])=>der(0x30,concat(...xs));
export function createReleaseIdentity(){
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
  const algorithm=Buffer.from('300d06092a864886f70d01010b0500','hex');
  const name=seq(der(0x31,seq(Buffer.from('0603550403','hex'),der(12,Buffer.from('Calvora Widgets')))));
  const serial=randomBytes(16);serial[0]=1;
  const validity=seq(der(0x17,Buffer.from('260101000000Z')),der(0x18,Buffer.from('20760101000000Z')));
  const tbs=seq(der(2,serial),algorithm,name,validity,name,publicKey.export({format:'der',type:'spki'}));
  const signed=sign('sha256',tbs,privateKey);
  const cert=seq(tbs,algorithm,der(3,concat(Buffer.from([0]),signed)));
  if(!new X509Certificate(cert).verify(publicKey))throw Error('Certificaatcontrole mislukt');
  return {privatePem:privateKey.export({format:'pem',type:'pkcs8'}).toString(),certificate:cert.toString('base64')};
}
export interface ReleaseIdentity {privatePem:string;certificate:string}
const u32=(n:number)=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const u64=(n:number)=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b};
const lp=(v:Buffer)=>concat(u32(v.length),v);
const sha=(...xs:Buffer[])=>createHash('sha256').update(concat(...xs)).digest();
export function signVerifiedApk(apk:Buffer,identity:ReleaseIdentity){
  let end=apk.length-22;
  while(end>=Math.max(0,apk.length-65557)&&(apk.readUInt32LE(end)!==0x06054b50||end+22+apk.readUInt16LE(end+20)!==apk.length))end--;
  if(end<0||end<apk.length-65557)throw Error('Ongeldig ZIP-archief');
  const cd=apk.readUInt32LE(end+16);
  if(cd+apk.readUInt32LE(end+12)!==end||apk.readUInt32LE(cd)!==0x02014b50)throw Error('Ongeldige centrale directory');
  if(apk.subarray(cd-16,cd).toString()==='APK Sig Block 42')throw Error('APK is al ondertekend');
  const chunks:Buffer[]=[];
  for(const part of [apk.subarray(0,cd),apk.subarray(cd,end),apk.subarray(end)]){
    for(let i=0;i<part.length;i+=1048576){
      const chunk=part.subarray(i,i+1048576);chunks.push(sha(Buffer.from([0xa5]),u32(chunk.length),chunk));
    }
  }
  const digest=sha(Buffer.from([0x5a]),u32(chunks.length),...chunks),algorithm=u32(0x0103);
  const cert=Buffer.from(identity.certificate,'base64'),key=createPrivateKey(identity.privatePem);
  const pub=createPublicKey(key).export({format:'der',type:'spki'});
  if(!new X509Certificate(cert).publicKey.equals(createPublicKey(key)))throw Error('Afwijkende signing-identiteit');
  const signedData=concat(lp(lp(concat(algorithm,lp(digest)))),lp(lp(cert)),lp(Buffer.alloc(0)));
  const signature=sign('sha256',signedData,key);
  const signer=concat(lp(signedData),lp(lp(concat(algorithm,lp(signature)))),lp(pub));
  const value=concat(u32(0x7109871a),lp(lp(signer)));
  const pair=concat(u64(value.length),value);
  const size=u64(pair.length+24);
  const block=concat(size,pair,size,Buffer.from('APK Sig Block 42'));
  return {block:block.toString('base64'),cd,end,sha256:sha(apk).toString('hex'),certificateSha256:sha(cert).toString('hex')};
}