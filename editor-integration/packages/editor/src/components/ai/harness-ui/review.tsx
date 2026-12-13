import { PlanReviewPanel } from './PlanReviewPanel'
import { answerDesignReview, useDesignReview } from '../harness-task'
import { serializeSceneContext } from '../ai-scene-serializer'
import './tokens.css'

const labels: Record<string, string> = {
  'plan.header': '设计方案',
  'plan.discuss': '继续讨论',
  'plan.approve': '确认并开始执行',
  'status.sent': '已发送',
}
export function DesignReview() {
  const { review, scope } = useDesignReview()
  if (!review || !scope) return null
  const approve = review.options.find((o) => o.label === review.intent.approve)
  if (!approve) return null
  const zones = serializeSceneContext().zones
  const rooms =
    scope.rooms.map((id) => zones.find((z) => z.id === id)?.name ?? id).join('、') || '整个场景'
  return (
    <PlanReviewPanel
      key={review.id + review.detail}
      review={{ id: review.id, plan: review.detail, question: review.question, approve }}
      pending={{
        key: review.id,
        snapshot: () => ({ channel: 'local' }),
        dismiss: async () => answerDesignReview(false),
        answer: async () => answerDesignReview(true),
      }}
      t={(key) => labels[key] ?? key}
      renderSlot={() => (
        <details className="text-xs">
          <summary>操作范围</summary>
          <p>
            {rooms} · {scope.moveExisting ? '可移动现有家具' : '保留现有家具位置'}
          </p>
          {scope.removeIds.length > 0 && <p>允许删除 {scope.removeIds.join('、')}</p>}
          {scope.goals.map((g) => (
            <p key={g.roomId + '@' + g.purpose}>
              {zones.find((z) => z.id === g.roomId)?.name ?? g.roomId} · {g.purpose} × {g.quantity}
              （{g.required ? '必需' : '可调整'}）
            </p>
          ))}
          <p>{scope.tools.join('、')}</p>
        </details>
      )}
    />
  )
}
