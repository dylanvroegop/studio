import {deviceOwner,WidgetError} from '@/lib/widgets/devices';
import {buildSnapshot,forDevice} from '@/lib/widgets/snapshot';
import {ensureDemoTrialActiveByUid} from '@/lib/demo-trial-server';
import {json} from '@/lib/vision/http';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 try{const uid=await deviceOwner(req);return (await ensureDemoTrialActiveByUid(uid))??json(forDevice(await buildSnapshot(uid)))}
 catch(e){return json({error:e instanceof WidgetError?e.message:'Synchronisatie niet beschikbaar.'},e instanceof WidgetError?e.status:503)}
}