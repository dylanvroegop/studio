import {releaseSignature} from '@/lib/widgets/release-server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function GET(_req:Request,{params}:{params:{run:string}}){
  try{return Response.json(await releaseSignature(params.run),{headers:{'Cache-Control':'public, max-age=86400, immutable'}})}
  catch{return Response.json({error:'Geen geverifieerde productiebuild beschikbaar.'},{status:409,headers:{'Cache-Control':'no-store'}})}
}