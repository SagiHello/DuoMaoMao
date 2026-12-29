// Joint coordinates are authored in millimetres, facing -Z. Convert once to
// metres and put the lowest contact on y=0. The same rounded bones define the
// rendered body, the placement preview and the server's ray hits.
function pose(name,head,shoulder,hip,left,right,turn=0,sideways=false){
  const opposite=([x,y,z])=>[-x,y,z]
  const parts=[]
  const bone=(a,b,r,limb)=>parts.push({a,b,r,limb})
  const pair=([,y,z],x)=>[[-x,y,z],[x,y,z]]
  const shoulders=pair(shoulder,10),hips=pair(hip,6)
  bone(head,head,18)
  bone(head,shoulder,4.5)
  bone(shoulder,hip,6)
  bone(...shoulders,5)
  bone(...hips,5)
  for(const [i,[elbow,hand,knee,foot]] of [left,right??left.map(opposite)].entries()){
    bone(shoulders[i],elbow,4.5,'arm'+i)
    bone(elbow,hand,4.5,'arm'+i)
    bone(hips[i],knee,5,'leg'+i)
    bone(knee,foot,5,'leg'+i)
  }
  // Turn profile poses slightly across the player's line of sight so that
  // a rear camera can still see bent elbows and knees.
  const c=Math.cos(turn),s=Math.sin(turn)
  function orient([x,y,z]){
    if(sideways)[x,y]=[-y,x]
    return [c*x+s*z,y,-s*x+c*z]
  }
  for(const p of parts){
    p.a=orient(p.a)
    p.b=orient(p.b)
  }
  const edges=parts.flatMap(({a,b,r})=>[{point:a,r},{point:b,r}])
  const bound=(i,sign)=>Math.max(...edges.map(({point,r})=>sign*point[i]+r))
  const center=i=>(bound(i,1)-bound(i,-1))/2
  const origin=[center(0),-bound(1,-1),center(2)]
  let radius=0,h=0
  for(const {point,r} of edges){
    for(let i=0;i<3;i++)point[i]=(point[i]-origin[i])/1000
    radius=Math.max(radius,Math.hypot(point[0],point[2])+r/1000)
    h=Math.max(h,point[1]+r/1000)
  }
  for(const p of parts)p.r/=1000
  // For free rotation about Y, one enclosing horizontal radius suffices.
  const w=2*radius
  return {name,w,h,d:w,parts}
}

export const standing=pose('站立',[0,142,0],[0,119,0],[0,74,0],
  [[-17,94,0],[-22,69,0],[-9,39,0],[-12,5,0]])
// Room for the swinging arms and legs. No additional vertical clearance.
standing.w=standing.d=.066

export const shapes=[
  pose('抱膝',[0,65,-4],[0,47,9],[0,6,14],
    [[-17,39,-14],[-10,20,-29],[-9,32,-9],[-9,5,-32]],null,1.1),
  pose('盘坐',[0,80,10],[0,57,11],[0,13,11],
    [[-20,34,6],[-32,15,-9],[-32,6,-13],[3,5,-19]],
    [[20,34,6],[32,15,-9],[32,6,-13],[-3,15,-14]]),
  pose('单膝跪',[0,105,-4],[0,83,2],[0,40,12],
    [[-17,61,-12],[-12,48,-32],[-9,40,-22],[-9,5,-22]],
    [[17,60,12],[16,39,25],[9,5,13],[9,5,48]],1.08),
  pose('俯卧',[0,18,-46],[0,9,-25],[0,10,19],
    [[-30,5,-40],[-18,4.5,-61],[-9,5,53],[-13,5,88]],null,-1.25),
  pose('侧蜷',[0,66,-7],[0,50,9],[0,8,8],
    [[-13.5,28,-4],[-12,41,-25],[-13,34,-15],[-9,7,-36]],null,-.32,true),
  pose('拱桥',[0,29,-59],[0,46,-43],[0,55,0],
    [[-21,25,-52],[-20,4.5,-67],[-12,34,27],[-12,5,47]],null,1.3),
  pose('劈叉',[0,72,2],[0,49,3],[0,6,0],
    [[-35,58,0],[-54,73,0],[-41,5,0],[-76,5,0]]),
  pose('倒立',[0,29,7],[0,52,7],[0,96,4],
    [[-26,30,2],[-21,4.5,0],[-24,124,4],[-45,153,9]])
]
