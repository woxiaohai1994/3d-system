'use client'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'

import { type Locale, SUPPORTED_LOCALES, useI18n } from '@pascal-app/editor/i18n'

import { useEffect, useState } from 'react'

export function LanguageSelector() {
  const { locale, setLocale, t } = useI18n()
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  return (
    <ChoiceMenu
      disabled={!ready}
      aria-label={t('Language')}
      className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
      onPick={(value) => setLocale(value as Locale)}
      value={locale}
    >
      {SUPPORTED_LOCALES.map((language) => (
        <Choice key={language.id} value={language.id}>
          {language.name}
        </Choice>
      ))}
    </ChoiceMenu>
  )
}
