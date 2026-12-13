import { createHash } from 'node:crypto';
import { getDrivingDistance } from './driving-distance-server';
import { detectStableStops, distanceMeters } from './gps-work-sessions';
import type { ContractorState, GpsPoint, GpsSuggestion } from './contractor';
import type { ContractorTravel } from './contractor-gps';

export async function calculateContractorTravel(db: FirebaseFirestore.Firestore,uid:string,data:ContractorState,date:string,points:GpsPoint[],gps:GpsSuggestion|null):Promise<ContractorTravel|undefined>{
  if(!data.profile.fixedTravel||!data.profile.originAddress.trim())return;
  const day=data.days.find(d=>d.date===date);
  if(!gps&&!day?.hours)return {origin:data.profile.originAddress,kmOut:0,kmDay:0,kmBack:0,complete:true,legs:[],warnings:[]};
  const visits=gps?.visits||[];
  const ids=visits.length?visits.map(v=>v.projectId):(data.days.find(d=>d.date===date)?.projectIds||[]);
  const projects=ids.map(id=>data.projects.find(p=>p.id===id)).filter((p):p is ContractorState['projects'][number]=>!!p&&!!p.address);
  if(!projects.length)return;
  type Stop={address:string;label:string;latitude:number;longitude:number};
  const projectStop=(p:typeof projects[number]):Stop=>({address:p.address,label:p.name||p.address,latitude:p.coords?.lat??NaN,longitude:p.coords?.lng??NaN});
  const stops:Stop[]=[projectStop(projects[0])];
  if(visits.length){
    const first=Date.parse(visits[0].startAt), last=Date.parse(visits.at(-1)!.endAt);
    for(const stop of detectStableStops(points.map((p,i)=>({...p,id:String(i)})))){
      if(Date.parse(stop.startAt)<first||Date.parse(stop.endAt)>last)continue;
      const project=data.projects.find(p=>p.coords&&distanceMeters(stop.point,{latitude:p.coords.lat,longitude:p.coords.lng})<=180);
      const next=project?projectStop(project):{address:`${stop.point.latitude.toFixed(5)},${stop.point.longitude.toFixed(5)}`,label:'Tussenstop',latitude:stop.point.latitude,longitude:stop.point.longitude};
      if(distanceMeters(stops.at(-1)!,next)>200)stops.push(next);
    }
  }else for(const project of projects.slice(1,-1))stops.push(projectStop(project));
  if(stops.length>30)throw new Error('Te veel tussenstops; controleer GPS-ruis.');
  const final=projectStop(projects.at(-1)!);
  if(stops.at(-1)!.address!==final.address)stops.push(final);
  const route=async(from:string,to:string)=>{
    if(from===to)return 0;
    const ref=db.doc(`users/${uid}/contractor/private/routes/${createHash('sha256').update('routes-v2\n'+from+'\n'+to).digest('hex')}`);
    const cached=(await ref.get()).data();
    if(cached&&Number.isFinite(cached.km)&&Date.now()-cached.checkedAt<90*86400_000)return cached.km as number;
    const result=await getDrivingDistance({originAddress:from,destinationAddress:to,quoteId:'',userId:uid,manualQuote:true});
    const km=Math.round(result.distanceKmOneWay*100)/100;
    if(!Number.isFinite(km)||km<=0)throw new Error('Routeafstand ontbreekt.');
    await ref.set({km,checkedAt:Date.now()});return km;
  };
  const origin=data.profile.originAddress;
  const pairs=[{from:origin,to:stops[0].address,fromLabel:'ALLSAFE Lelystad',toLabel:stops[0].label},
    ...stops.slice(1).map((s,i)=>({from:stops[i].address,to:s.address,fromLabel:stops[i].label,toLabel:s.label})),
    {from:stops.at(-1)!.address,to:origin,fromLabel:stops.at(-1)!.label,toLabel:'ALLSAFE Lelystad'}];
  const legs=await Promise.all(pairs.map(async p=>({from:p.fromLabel,to:p.toLabel,km:await route(p.from,p.to)})));
  return{origin,kmOut:legs[0].km,kmBack:legs.at(-1)!.km,kmDay:Math.round(legs.slice(1,-1).reduce((s,l)=>s+l.km,0)*100)/100,complete:true,legs,
    warnings:['Vergoedingskilometers via wegroutes: vaste heen/terugrit vanaf ALLSAFE, onafhankelijk van hotel. Tussenritten via herkende stops; niet-herkende omwegen kunnen ontbreken.']};
}
