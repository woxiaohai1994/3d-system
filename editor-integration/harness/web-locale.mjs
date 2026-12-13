// Locale changes use the native settings service so active conversations keep their host.
export const inject = ['settings']
export function apply(ctx) {
  let pending = Promise.resolve()
  const sync = (message) => {
    if (message?.kind !== 'set-locale' || !['zh', 'en'].includes(message.locale)) return
    pending = pending.then(async () => {
      await ctx.settings.update('locale', { preference: message.locale })
      if (process.connected) process.send({ kind: 'locale-applied', locale: message.locale })
    }).catch(() => {}) // The host retries on the next poll until the setting is available.
  }
  sync({ kind: 'set-locale', locale: process.env.PASCAL_UI_LOCALE })
  process.on('message', sync)
  ctx.on('dispose', () => process.off('message', sync))
}
