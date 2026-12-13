import 'server-only';
import {createHash,createPublicKey,randomBytes} from 'node:crypto';
import {initFirebaseAdmin} from '@/firebase/admin';
import {validProof} from './proof';
export class WidgetError extends Error {constructor(public status:number,message:string){super(message)}}
const db=()=>initFirebaseAdmin().firestore;
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const deviceRef=(id:string)=>db().collection('widget_devices').doc(id);
export const preferences=(uid:string)=>db().collection('widget_preferences').doc(uid);
export async function createPairCode(uid:string){
  const code=randomBytes(16).toString('hex'),expires=Date.now()+300000;
  await db().collection('widget_pair_codes').doc(digest(code)).create({uid,expires});
  return {code,expires};
}
export async function redeem(code:string,pub:string,name:string){
  if(!/^[a-f0-9]{32}$/.test(code)||pub.length>200||!name.trim()||name.length>80)throw new WidgetError(400,'Ongeldige koppelgegevens.');
  let key;try{key=createPublicKey({key:Buffer.from(pub,'base64'),format:'der',type:'spki'})}catch{throw new WidgetError(400,'Ongeldige sleutel.')}
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw new WidgetError(400,'Ongeldige apparaatsleutel.');
  const id=digest(pub),ref=db().collection('widget_pair_codes').doc(digest(code));
  await db().runTransaction(async tx=>{
    const p=(await tx.get(ref)).data();
    if(!p||p.expires<=Date.now()||(p.usedBy&&p.usedBy!==id))throw new WidgetError(401,'Koppelcode vervallen of gebruikt.');
    if(p.usedBy===id)return;
    tx.set(deviceRef(id),{uid:p.uid,pub,name,created:Date.now(),expires:Date.now()+365*86400000,revoked:false,lastSeen:0,nonces:[]});
    tx.update(ref,{usedBy:id});
  });
  return {id};
}
export async function deviceOwner(req:Request){
  const id=req.headers.get('x-device')||'',nonce=req.headers.get('x-nonce')||'',stamp=Number(req.headers.get('x-time')),sig=req.headers.get('x-proof')||'';
  if(!/^[0-9a-f]{64}$/.test(id))throw new WidgetError(401,'Koppel opnieuw.');
  return db().runTransaction(async tx=>{
    const ref=deviceRef(id),d=(await tx.get(ref)).data(),now=Date.now();
    if(!d||d.revoked||d.expires<=now)throw new WidgetError(401,'Apparaattoegang verlopen.');
    if(!validProof(d.pub,id,stamp,nonce,sig,now))throw new WidgetError(403,'Controleer de klok op het apparaat.');
    const recent=(d.nonces as {nonce:string;stamp:number}[]).filter(x=>x.stamp>=now-90000);
    if(recent.some(x=>x.nonce===nonce)||recent.length>=90)throw new WidgetError(429,'Probeer opnieuw.');
    tx.update(ref,{lastSeen:now,nonces:[...recent,{nonce,stamp}]});return String(d.uid);
  });
}
export async function listDevices(uid:string){
  const snap=await db().collection('widget_devices').where('uid','==',uid).get();
  return snap.docs.map(x=>({id:x.id,name:String(x.get('name')),lastSeen:Number(x.get('lastSeen')),revoked:!!x.get('revoked'),expires:Number(x.get('expires'))}));
}
export async function revoke(uid:string,id:string){
  const ref=deviceRef(id);await db().runTransaction(async tx=>{if((await tx.get(ref)).get('uid')!==uid)throw new WidgetError(404,'Onbekend apparaat.');tx.update(ref,{revoked:true})});
}
