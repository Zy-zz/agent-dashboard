export function layoutRoles(roles,sizes,gap=58){
  const ranks=[...new Set(roles.map(r=>r.column??0))].sort((a,b)=>a-b);
  const columns=ranks.map(rank=>roles.filter(r=>(r.column??0)===rank).map(r=>r.id));
  const widths=columns.map(ids=>Math.max(...ids.map(id=>sizes[id].width)));
  const heights=columns.map(ids=>ids.reduce((n,id)=>n+sizes[id].height,0)+(ids.length-1)*gap);
  const height=Math.max(...heights,160)+112;let x=64;const positions={};
  columns.forEach((ids,i)=>{let y=(height-heights[i])/2;ids.forEach(id=>{positions[id]={x:x+(widths[i]-sizes[id].width)/2,y,width:sizes[id].width,height:sizes[id].height};y+=sizes[id].height+gap;});x+=widths[i]+136;});
  return {positions,width:x-136+64,height};
}
export function layoutFleet(data,sizes,gap=36){
  const positions={},machines={},clusters={};let x=48,maxHeight=0;
  for(const machine of data.machines){
    const roles=data.roles.filter(r=>r.machine_id===machine.id);
    const width=Math.max(216,...roles.map(r=>sizes[r.id].width))+104;
    let y=104;
    for(const cluster of data.clusters.filter(c=>c.machine_id===machine.id)){
      const top=y;y+=40;
      const members=roles.filter(r=>r.cluster_id===cluster.id);
      for(const role of members){
        positions[role.id]={x:x+22,y,width:sizes[role.id].width,height:sizes[role.id].height};
        y+=sizes[role.id].height+gap;
      }
      if(members.length)y-=gap;
      clusters[cluster.id]={x:x+10,y:top,width:width-20,height:y-top+16};y+=42;
    }
    machines[machine.id]={x,y:40,width,height:Math.max(180,y-40)};
    maxHeight=Math.max(maxHeight,40+machines[machine.id].height);x+=width+128;
  }
  return {positions,machines,clusters,width:x-128+48,height:maxHeight+114};
}
export function recentRoleCall(data,roleId,agentId=null){
  const ids=new Set(data.agents.filter(a=>a.role_id===roleId&&(!agentId||a.id===agentId)).map(a=>a.id));
  const last=data.calls.filter(c=>ids.has(c.agent_id)).at(-1);
  return {call:last||null,tps:last?.generation_seconds>0&&last.output!==null?last.output/last.generation_seconds:null,ttft:last?.ttft??null};
}

export function easeOut(progress){return 1-(1-progress)**3;}
export function blendCamera(from,to,progress){
  return Object.fromEntries(['x','y','scale'].map(key=>[key,from[key]+(to[key]-from[key])*progress]));
}
export function blendLayout(from,to,progress){
  const result={...to};
  for(const key of ['positions','machines','clusters']){
    if(!to[key])continue;result[key]={};
    for(const [id,target] of Object.entries(to[key])){
      const start=from[key]?.[id]||target;
      result[key][id]=Object.fromEntries(['x','y','width','height'].map(k=>[k,start[k]+(target[k]-start[k])*progress]));
    }
  }
  return result;
}

export function zoomCameraAt(camera, factor, x, y){
  const scale=Math.max(.15,Math.min(1.7,camera.scale*factor));
  const ratio=scale/camera.scale;
  return {x:x-(x-camera.x)*ratio,y:y-(y-camera.y)*ratio,scale};
}

export function wheelCamera(camera, event, {width,height,x,y}){
  const {deltaMode,deltaX,deltaY,ctrlKey}=event;
  const dx=deltaX*(deltaMode===1?16:deltaMode===2?width:1);
  const dy=deltaY*(deltaMode===1?16:deltaMode===2?height:1);
  if(ctrlKey) return dy ? zoomCameraAt(camera,Math.exp(-dy*.008),x,y) : camera;
  return dx||dy ? {...camera,x:camera.x-dx,y:camera.y-dy} : camera;
}

export const edgeClearance=4;

export function rectanglePort(rect, dx, dy, gap=edgeClearance){
  const halfWidth=rect.width/2,halfHeight=rect.height/2;
  const reach=Math.min((halfWidth+gap)/Math.abs(dx),(halfHeight+gap)/Math.abs(dy));
  return {x:rect.x+halfWidth+reach*dx,y:rect.y+halfHeight+reach*dy};
}

export function edgeArrowMarker(id, cssClass=''){
  return `<marker id="${id}" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="6" viewBox="0 0 7 6" refX="7" refY="3" orient="auto"><path class="${cssClass}" d="M0 0L7 3L0 6Z"/></marker>`;
}

function pointText(point){return `${point.x},${point.y}`;}

function roundedRoute(points){
  const route=points.filter((point,index)=>!index||point.x!==points[index-1].x||point.y!==points[index-1].y);
  let path=`M${pointText(route[0])}`;
  for(let i=1;i<route.length-1;i++){
    const before=route[i-1],corner=route[i],after=route[i+1];
    const approach=Math.hypot(corner.x-before.x,corner.y-before.y),leave=Math.hypot(after.x-corner.x,after.y-corner.y);
    const radius=Math.min(12,approach/2,leave/2);
    const trim=(toward,length)=>({x:corner.x+(toward.x-corner.x)*radius/length,y:corner.y+(toward.y-corner.y)*radius/length});
    path+=` L${pointText(trim(before,approach))} Q${pointText(corner)} ${pointText(trim(after,leave))}`;
  }
  return `${path} L${pointText(route.at(-1))}`;
}

export function roleEdgeRoute(from,to,fromMachine,toMachine,{between=false,feedback=false,bottom=null}={}){
  if(fromMachine.x!==toMachine.x){
    const dir=Math.sign(toMachine.x-fromMachine.x);
    const start=rectanglePort(from,dir,0),end=rectanglePort(to,-dir,0);
    const exit=dir>0?fromMachine.x+fromMachine.width+26:fromMachine.x-26;
    const entry=dir>0?toMachine.x-26:toMachine.x+toMachine.width+26;
    const lane=(exit+entry)/2;
    if(bottom!==null){
      const path=roundedRoute([start,{x:exit,y:start.y},{x:exit,y:bottom},{x:entry,y:bottom},{x:entry,y:end.y},end]);
      return {path,start,end,label:{x:lane,y:bottom}};
    }
    const path=roundedRoute([start,{x:lane,y:start.y},{x:lane,y:end.y},end]);
    return {path,start,end,label:{x:lane,y:(start.y+end.y)/2-12}};
  }
  if(between||feedback){
    const start=rectanglePort(from,1,0),end=rectanglePort(to,1,0);
    const lane=fromMachine.x+fromMachine.width-(feedback?22:42);
    const path=roundedRoute([start,{x:lane,y:start.y},{x:lane,y:end.y},end]);
    return {path,start,end,label:{x:lane,y:(start.y+end.y)/2+(feedback?14:-14)}};
  }
  const dir=to.y>from.y?1:-1;
  const start=rectanglePort(from,0,dir),end=rectanglePort(to,0,-dir);
  const middle=(start.y+end.y)/2;
  const path=`M${pointText(start)} C${start.x},${middle} ${end.x},${middle} ${pointText(end)}`;
  return {path,start,end,label:{x:(start.x+end.x)/2+35,y:middle}};
}
