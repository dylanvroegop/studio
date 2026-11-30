import {resolveUid} from '@/lib/bank-api-auth';
import {ensureDemoTrialActiveByUid} from '@/lib/demo-trial-server';
import {change,management} from '@/lib/widgets/manage';
import {WidgetError} from '@/lib/widgets/devices';
import {json} from '@/lib/vision/http';
export const dynamic='force-dynamic';
async function handle(req:Request,writing:boolean){
 const uid=await resolveUid(req).catch(()=>null);if(!uid)return json({error:'Log opnieuw in.'},401);
 try{return (await ensureDemoTrialActiveByUid(uid))??json(writing?await change(uid,await req.json()):await management(uid,new URL(req.url).searchParams.has('refresh')))}
 catch(e){return json({error:e instanceof WidgetError?e.message:'Widgetbeheer kon de gegevens niet laden.'},e instanceof WidgetError?e.status:503)}
}
export const GET=(r:Request)=>handle(r,false);
export const POST=(r:Request)=>handle(r,true);