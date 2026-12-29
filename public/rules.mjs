import {icon as I} from './icons.mjs'

export function rulesContent(){
 const line=(topic,icon,title,desc)=>'<div class="line" data-rule="'+topic+'"><div class="badge">'+I(icon)+'</div><div><h3>'+title+'</h3><p>'+desc+'</p></div></div>'
 return line('team','Users','组队开局','2–5 人有 1 名猎手，6–8 人有 2 名猎手，其余都是火柴人。房主可添加电脑玩家补位。')+
 line('hider','Box','火柴人先躲 120 秒','拖动小人，松手贴住表面。也可点「摆放」飞到高处。猎手出动后仍能换位置。拖空白处可 360° 环视。正对墙面时，W/S 上下、A/D 横移，手机用摇杆。跳跃可脱离。')+
 line('paint','Palette','给自己画伪装','按 C 或点调色盘，选「场景取色」连续取色，回画室画在身上。拖空白处旋转，点「应用涂装」保存。折叠后静止不动，配色越像周围，越难被电脑猎手发现。')+
 line('hunter','Crosshair','猎手有 180 秒搜寻','倒计时结束后才能出发。霰弹枪可同时击中圈内多个目标，障碍物可挡住弹丸。每人每次最多中 1 枪，中 2 枪淘汰。全部淘汰则猎手胜，否则时间到火柴人胜。')+
 line('chat','Chat','联机聊天与观战','按 T 或点聊天，选择全体或同阵营。淘汰后只能与其他淘汰玩家聊天，按 Q / E 或点左右按钮切换队友视角。')+
 '<div class="note">电脑用 WASD 移动，空格跳跃。拖动画面转向，点击锁定鼠标，Esc 释放。左键或 F 射击，Z 放大。1–8 换姿势，0 站立，C 画室，R 自由摆放。<br>触屏用左侧摇杆移动，右侧滑动转向，点按按钮操作。</div>'
}
