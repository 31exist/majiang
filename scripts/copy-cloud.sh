#!/bin/bash
# 只同步当前四个业务云函数；目标目录是可重新生成的编译产物，不操作线上云函数。
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$PROJECT_ROOT/cloudfunctions"
BUILD_ROOT="$PROJECT_ROOT/unpackage/dist/dev/mp-weixin"
DST="$BUILD_ROOT/cloudfunctions"
FUNCTIONS=(addRecord getStats getMonthList getRecord)

if [ ! -d "$BUILD_ROOT" ]; then
    echo "请先在 HBuilderX 运行到微信小程序，生成开发编译目录。" >&2
    exit 1
fi

# 完成检查后才改动目标，防止空目录或缺文件被当成函数发布。
for name in "${FUNCTIONS[@]}"; do
    if [ ! -s "$SRC/$name/index.js" ] || [ ! -s "$SRC/$name/package.json" ]; then
        echo "云函数 $name 缺少有效的 index.js 或 package.json，未修改编译目录。" >&2
        exit 1
    fi
done

# 临时目录必须在小程序项目之外，避免开发者工具索引后又读取已移动的路径。
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/majiang-cloudfunctions-stage.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
for name in "${FUNCTIONS[@]}"; do
    cp -R "$SRC/$name" "$STAGE/$name"
done

# 编译产物完整替换，自动清除 deleteRecord 等不在清单内的历史目录。
rm -rf "$DST"
mv "$STAGE" "$DST"
printf '已同步 %s 个云函数到：%s\n' "${#FUNCTIONS[@]}" "$DST"
for name in "${FUNCTIONS[@]}"; do
    printf '  %s\n' "$name"
done
printf '请在微信开发者工具上传部署以上四个函数（云端安装依赖）。\n'
printf '本脚本不创建空函数目录，也不删除任何线上云函数。\n'
