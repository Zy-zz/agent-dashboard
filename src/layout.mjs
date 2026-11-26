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
