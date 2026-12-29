// Millimetres in a common joint frame. A toy has a round head, a soft capsule
// torso of the same width and four equally thick bending limbs. The geometry
// also defines ray hits, surface clearance and the paint atlas (stable order).
const bodyRadius=19,limbRadius=9
function pose(name,head,shoulder,hip,left,right,turn=0,sideways=false){
  const opposite=([x,y,z])=>[-x,y,z]
  const parts=[]
  const bone=(a,b,r,limb)=>parts.push({a,b,r,limb})
  const pair=([,y,z],x)=>[[-x,y,z],[x,y,z]]
  const shoulders=pair(shoulder,21),hips=pair(hip,10.5)
  const spine=t=>shoulder.map((q,i)=>q+(hip[i]-q)*t)
  bone(head,head,bodyRadius)
  bone(head,shoulder,limbRadius)
  // Stop the round caps just below the head and around the hip sockets.
  bone(spine(10/44),spine(35/44),bodyRadius)
  bone(...shoulders,limbRadius)
  bone(...hips,limbRadius)
  for(const [i,[elbow,hand,knee,foot]] of [left,right??left.map(opposite)].entries()){
    bone(shoulders[i],elbow,limbRadius,'arm'+i)
    bone(elbow,hand,limbRadius,'arm'+i)
    bone(hips[i],knee,limbRadius,'leg'+i)
    bone(knee,foot,limbRadius,'leg'+i)
  }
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
  const w=2*radius
  return {name,w,h,d:w,parts,side:orient([1,0,0]),front:orient([0,0,-1])}
}

export const standing=pose('站立',[0,141,0],[0,111,0],[0,67,0],
  [[-26,86,0],[-28,61,0],[-11.5,38,0],[-13,9,0]])
// Include the reach of the walking and jumping animation at every heading.
standing.w=standing.d=.084

export const shapes=[
  pose('抱膝',[0,70,-7],[0,49,14],[0,9,31],
    [[-26,37,-8],[-9,20,-12],[-13,23,6],[-12,9,-19]],null,1.1),
  pose('盘坐',[0,86,7],[0,56,10],[0,12,10],
    [[-28,32,6],[-26,12,-9],[-34,9,-7],[-6,9,-17]],
    [[28,32,6],[26,12,-9],[34,9,-7],[6,18,-17]]),
  pose('单膝跪',[0,109,-7],[0,80,0],[0,38,12],
    [[-27,61,-16],[-17,42,-29],[-12,38,-17],[-12,9,-17]],
    [[26,57,8],[23,35,20],[12,9,13],[12,9,42]],1.08),
  pose('俯卧',[0,19,-51],[0,18,-21],[0,18,23],
    [[-39,10,-37],[-33,9,-61],[-13,10,51],[-18,9,80]],null,-1.25),
  pose('侧蜷',[0,72,-9],[0,51,12],[0,8,5],
    [[-23,30,-1],[-18,44,-21],[-14,25,-19],[-12,3,-38]],null,-.32,true),
  pose('拱桥',[0,21,-62],[0,41,-40],[0,60,0],
    [[-28,25,-58],[-23,9,-77],[-14,36,16],[-13,9,27]],null,1.3),
  pose('劈叉',[0,84,0],[0,54,0],[0,10,0],
    [[-45,60,0],[-65,75,0],[-39.5,9,0],[-68.5,9,0]]),
  pose('倒立',[0,23,8],[0,53,6],[0,97,4],
    [[-33,31,1],[-21,9,0],[-23,123,4],[-40,146,6]])
]
