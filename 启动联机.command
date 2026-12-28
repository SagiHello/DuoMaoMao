#!/bin/zsh
# macOS 双击入口。服务仅在本机运行，关闭终端窗口即可停止。
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
if ! command -v node >/dev/null; then
  echo "请先安装 Node.js 20 或更新版本。单人练习可以直接双击 index.html。"
  exit 1
fi
if [[ ! -f node_modules/ws/package.json ]]; then
  echo "联机组件缺失。请在项目目录运行 npm ci 安装依赖。"
  exit 1
fi
export PORT=${PORT:-3000}
address="http://localhost:$PORT"
if curl --noproxy '*' --max-time 1 -fsS "$address/" 2>/dev/null | grep -q '躲猫猫 · 3D 多人捉迷藏'; then
  open "$address/"
  exit 0
fi
echo "游戏运行期间请保持此窗口开启。按 Control+C 停止服务。"
(
  for i in {1..20}; do
    sleep 0.3
    if curl --noproxy '*' --max-time 1 -fsS "$address/" 2>/dev/null | grep -q '躲猫猫 · 3D 多人捉迷藏'; then
      open "$address/"
      break
    fi
  done
) &
exec node server.mjs
