/**
 * A screen's verdict where a list shows it: the word with its dot, and the
 * one sentence under it. Read from the house status (lib/houseStatus.tsx), so
 * every list says exactly what Home and the band say.
 */

import type { StatusScreen } from '../api';
import { screenOf, screenWord, statusLine, useHouseStatus, useHouseStatusError } from '../lib/houseStatus';
import { t } from '../../src/core/i18n.js';
import { StatusWord } from './ui/ad';

export function ScreenStatusCell({
  source,
  id,
  sentenceClassName,
}: {
  source: StatusScreen['source'];
  id: string;
  sentenceClassName?: string;
}) {
  const house = useHouseStatus();
  const error = useHouseStatusError();
  const screen = screenOf(house, source, id);
  if (!screen) return <span className="text-ink-2">{error && !house ? t('admin.screenStatus.unavailable') : t('admin.screenStatus.checking')}</span>;
  return (
    <>
      <StatusWord tone={screen.status.tone}>{screenWord(screen.status)}</StatusWord>
      <span className={sentenceClassName}>{statusLine(screen)}</span>
    </>
  );
}
