# 漫游人偶

六个人偶与凳子由本项目用 Blender 建模。动作与骨架来自 Quaternius 的 [Universal Animation Library Standard](https://quaternius.com/packs/universalanimationlibrary.html)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。使用[无根运动的优化版 GLB](https://raw.githubusercontent.com/Seyamalam/blood-league-kickoff/main/public/assets/vendor/quaternius/universal-animation-library.glb)，[来源和校验记录](https://github.com/Seyamalam/blood-league-kickoff/blob/main/docs/ASSET_CREDITS.md)。只保留待机、走、跑、跳、蹲、蹲行、坐下、坐姿、起身九个片段。原始示例网格已替换。

在 editor-integration 目录用 Blender 5.2 重建。下载上述 GLB 到本地后运行以下命令。脚本校验 SHA-256。第二个文件名可选，用于保留可编辑母版。项目运行时只需要 cast.glb。

    blender --factory-startup -b --python-exit-code 1 -P scripts/build-walkers.py -- input.glb walkers.blend
