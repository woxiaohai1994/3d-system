// Previously cached chat panels must refresh before they can start another editor run.
export function POST() {
  return Response.json(
    { error: '此会话入口已迁移。请刷新编辑器，在 AI 助手中打开 DeepSeek Harness。' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  )
}
