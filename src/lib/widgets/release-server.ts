import 'server-only';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {initFirebaseAdmin} from '@/firebase/admin';
import {createReleaseIdentity,signVerifiedApk,type ReleaseIdentity} from './apk-signature';
const repo='dylanvroegop/studio',repositoryId=1133299183;
const api='https://api.github.com/repos/'+repo;
async function metadata(path:string){
  const r=await fetch(api+path,{cache:'no-store',headers:{Accept:'application/vnd.github+json','User-Agent':'Calvora-release'}});
  if(!r.ok)throw Error('GitHub-gegevens ontbreken');return r.json();
}
// Alleen de bytes van een door GitHub geverifieerd main-artifact komen bij de signer.
// De aanroeper kan uitsluitend een runnummer kiezen. Sleutels verlaten Firestore/de server nooit.
export async function releaseSignature(runId:string){
  if(!/^[1-9]\d{0,17}$/.test(runId))throw Error('Ongeldige run');
  if(process.env.VERCEL_ENV&&process.env.VERCEL_ENV!=='production')throw Error('Alleen productie');
  const run=await metadata('/actions/runs/'+runId);
  if(run.repository?.id!==repositoryId||run.head_repository?.id!==repositoryId||run.head_branch!=='main'||
     !['push','workflow_dispatch'].includes(run.event)||run.path!=='.github/workflows/android-widgets.yml'||!Number.isSafeInteger(run.run_number))throw Error('Geen productiebouw');
  const [jobs,artifacts]=await Promise.all([metadata('/actions/runs/'+runId+'/jobs'),metadata('/actions/runs/'+runId+'/artifacts')]);
  if(!['verify','web','device'].every(name=>jobs.jobs.some((j:{name:string;conclusion:string})=>j.name===name&&j.conclusion==='success')))throw Error('Controles niet afgerond');
  const artifact=artifacts.artifacts.find((a:{name:string;expired:boolean})=>a.name==='unsigned-for-release'&&!a.expired);
  if(!/^sha256:[a-f0-9]{64}$/.test(artifact?.digest??'')||artifact.size_in_bytes>25*1024*1024)throw Error('Artifact niet beschikbaar');
  const fs=initFirebaseAdmin().firestore,cache=fs.collection('widget_release_signatures').doc(artifact.digest.slice(7));
  const previous=await cache.get();if(previous.exists)return previous.data();
  const tag='widgets-'+run.run_number;
  const archive=await fetch('https://github.com/'+repo+'/releases/download/'+tag+'/verified-unsigned.zip',{cache:'no-store'});
  if(!archive.ok)throw Error('Buildarchief niet beschikbaar');
  const bytes=Buffer.from(await archive.arrayBuffer());
  if(bytes.length!==artifact.size_in_bytes||'sha256:'+createHash('sha256').update(bytes).digest('hex')!==artifact.digest)throw Error('Artifactdigest wijkt af');
  const files=unzipSync(bytes,{filter:e=>e.name==='app-release-unsigned.apk'&&e.originalSize<35*1024*1024});
  const apk=files['app-release-unsigned.apk'];if(!apk)throw Error('Release-APK ontbreekt');
  const identityRef=fs.collection('widget_release_private').doc('android-v1');
  const identity=await fs.runTransaction(async tx=>{
    const item=await tx.get(identityRef);if(item.exists)return item.data() as ReleaseIdentity;
    const material=createReleaseIdentity();tx.create(identityRef,material);return material;
  });
  const result=signVerifiedApk(Buffer.from(apk),identity);
  await cache.set(result);return result;
}