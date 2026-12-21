#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.local/bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
node editor-integration/scripts/release-local.mjs preview
result=$?
if [ "$result" -ne 0 ]; then read -r -p "测试版启动失败，按回车关闭…"; fi
exit "$result"
