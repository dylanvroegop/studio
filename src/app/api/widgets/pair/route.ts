import {redeem,WidgetError} from '@/lib/widgets/devices';
import {json} from '@/lib/vision/http';
import {z} from 'zod';
const input=z.object({code:z.string().length(32),pub:z.string().max(200),name:z.string().min(1).max(80)});
export async function POST(req:Request){
 const body=input.safeParse(await req.json().catch(()=>null));
 if(!body.success)return json({error:'Ongeldige koppelgegevens.'},400);
 try{return json(await redeem(body.data.code,body.data.pub,body.data.name))}
 catch(e){return json({error:e instanceof WidgetError?e.message:'Koppelen mislukt.'},e instanceof WidgetError?e.status:503)}
}