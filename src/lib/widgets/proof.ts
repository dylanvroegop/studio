import {verify} from 'node:crypto';
export function validProof(pub:string,id:string,stamp:number,nonce:string,sig:string,now:number) {
  if(!Number.isSafeInteger(stamp)||Math.abs(now-stamp)>90000||!/^[0-9a-f-]{36}$/.test(nonce)||sig.length>120)return false;
  try{return verify('sha256',Buffer.from(['calvora-widgets-v1','GET','/api/widgets/snapshot',id,stamp,nonce].join('\n')),
    {key:Buffer.from(pub,'base64'),format:'der',type:'spki'},Buffer.from(sig,'base64'))}catch{return false}
}