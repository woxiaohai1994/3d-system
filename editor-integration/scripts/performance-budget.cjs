const referenceHome = '95688dcfd2000bffee21ff66e6038bf03fe23981b8ae970ca951979615a415c2'
const referenceScenes = new Set([
  referenceHome,
  '3f9fc249ccfae5562b4b8170ec1add2224a7acc574cedd893f881dde3ab50b93',
  'a8bd612ab47150c6ff9cc19b4d3744a858cbcee221c3d9a1eb57e2bbcb4b590e',
])
const route =
  'clay materials clay materials rendered solid rendered solid edges-off edges-soft shadow-off shadow-on hide show rain clear rain clear night noon'
const checkPerformance = (report, mode) => {
  if (mode !== 'release' && mode !== 'regression') throw Error('未知验收档位')
  const strict = mode === 'release'
  const issues = []
  const limit = (name, n, max) => {
    if (!Number.isFinite(n) || n > max) issues.push(name + ' ' + (n ?? '未采集') + ' > ' + max)
  }
  if (!report.build?.startsWith('oak-')) issues.push('需要预构建版本')
  if (
    !report.graphHash ||
    report.errors?.length !== 0 ||
    Object.keys(report.after?.failures ?? {}).length
  )
    issues.push('场景或渲染错误')
  limit('可见 ms', report.marks?.visible, strict ? 2000 : 6000)
  limit('初始构建完成 ms', report.marks?.settled, strict ? 2000 : 6500)
  if (report.steps?.map((step) => step.k).join(' ') !== route) issues.push('操作路线不完整')
  const seen = new Set()
  for (const s of report.steps || []) {
    const again = seen.has(s.k)
    seen.add(s.k)
    if (referenceScenes.has(report.graphHash) && ['clay', 'materials', 'rendered', 'solid'].includes(s.k)) {
      const b = s.batches
      if (s.sh !== 0 || s.pipes !== 0 || s.asyncPipes !== 0)
        issues.push(s.k + ' 外观切换有新编译或缺少编译计数')
      if (!(b?.initial > 0 && b.retained === b.initial && b.current === b.initial))
        issues.push(s.k + ' 外观切换未复用全部模型批次')
    }
    const cap = strict
      ? s.k === 'hide' || s.k === 'show'
        ? 17
        : again
          ? 33
          : 50
      : s.k === 'clay' && !again
        ? 430
        : s.k === 'rendered' && !again
          ? 260
          : s.k === 'hide' || s.k === 'show'
            ? 50
            : 160
    limit(s.k + ' ms', s.max, cap)
    if (!Number.isInteger(s.n) || s.n < 15) issues.push(s.k + ' 帧样本不足')
  }
  const o = report.orbit
  if (o?.profile) issues.push('性能诊断采样不能作为交付结果')
  if (!o || o.n < 1200 || !Number.isFinite(o.n)) issues.push('绕拍不足 1200 帧')
  if (!o?.clay || o.shading !== 'rendered' || o.samples !== 4) issues.push('绕拍画质不符')
  if (!(o?.pixels?.[0] >= (strict ? 1920 : 1156) && o?.pixels?.[1] >= (strict ? 1080 : 950)))
    issues.push('绘制尺寸不足')
  if (!(o?.hz >= (strict ? 59.9 : 59))) issues.push('平均提交帧率不足')
  limit('P95 ms', o?.p95, 17)
  limit('最长间隔 ms', o?.max, strict ? 17 : 34)
  limit('超过 25ms 的帧数', o?.over25, strict ? 0 : 6)
  return issues
}
module.exports = { checkPerformance, route, referenceHome }
