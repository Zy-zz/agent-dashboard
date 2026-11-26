// shortcut: fixture role order; use runtime layout when connecting arbitrary roles.
export function layoutRoles(roles,sizes,gap=58){
  const columns=[['lead'],['research','build','test'],['verify','deliver']].map(ids=>ids.filter(id=>roles.some(r=>r.id===id))).filter(ids=>ids.length);
  const widths=columns.map(ids=>Math.max(...ids.map(id=>sizes[id].width)));
  const heights=columns.map(ids=>ids.reduce((n,id)=>n+sizes[id].height,0)+(ids.length-1)*gap);
  const height=Math.max(...heights,160)+112;let x=64;const positions={};
  columns.forEach((ids,i)=>{let y=(height-heights[i])/2;ids.forEach(id=>{positions[id]={x:x+(widths[i]-sizes[id].width)/2,y,width:sizes[id].width,height:sizes[id].height};y+=sizes[id].height+gap;});x+=widths[i]+136;});
  return {positions,width:x-136+64,height};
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
  const positions={};
  for(const [id,target] of Object.entries(to.positions)){
    const start=from.positions[id]||target;
    positions[id]=Object.fromEntries(['x','y','width','height'].map(key=>[key,start[key]+(target[key]-start[key])*progress]));
  }
  return {...to,positions};
}
