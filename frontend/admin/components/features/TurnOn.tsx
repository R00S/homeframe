/**
 * Turning a feature on walks through only what it still needs (ADMIN-UX-PLAN
 * §16.2), with the same connection forms as Settings → Connections embedded
 * (connectionFor.tsx), or the help article where the thing is set up in Home
 * Assistant. It finishes on the feature working and where to try it.
 */

import { useState } from 'react';

import type { FeatureInfo } from '../../api/features';
import { HelpLink } from '../help/HelpSheet';
import { Button } from '../ui/ad';
import { CONNECTION_FOR } from './connectionFor';
import { whereSetUp } from './ConnectionsOverview';
import { DependencyState, inSentence } from './DependencyBadge';
import { depName, depWhat, featureName, featureWhere, needExplanation } from './names';
import { featureById, refreshFeatures, useFeatures } from './useFeatures';
import { t } from '../../../src/core/i18n.js';

export function TurnOn({ feature, onClose }: { feature: FeatureInfo; onClose: () => void }) {
  const catalog = useFeatures();
  // The catalog as it is now: a save below re-reads it, and the steps follow.
  const now = featureById(catalog, feature.id) ?? feature;
  const [checking, setChecking] = useState(false);
  const steps = now.needs.filter((need) => need.required && !need.satisfied);
  const ready = steps.length === 0;
  const name = featureName(now);

  return (
    <section className="hda-walk" aria-labelledby={`walk-${feature.id}`}>
      <h3 id={`walk-${feature.id}`}>{ready ? t('admin.features.walk.ready', { name }) : t('admin.features.walk.title', { name })}</h3>
      {ready ? (
        <p className="hda-walk__done">
          {t('admin.features.walk.done', { name })}{now.where ? <>{' '}{t('admin.features.walk.tryIt', { where: featureWhere(now) })}</> : null}
        </p>
      ) : (
        <ol className="hda-walk__steps">
          {steps.map((need) => {
            const dep = need.dependency;
            const form = CONNECTION_FOR[dep.id];
            return (
              <li key={need.ids.join('|')} className="hda-walk__step">
                <header>
                  <span>{depName(dep)}</span>
                  <DependencyState dep={dep} />
                </header>
                <p className="m-0 text-sm text-ink-2">{needExplanation(now.id, need) || depWhat(dep)}</p>
                {form ? <form.Form /> : (() => {
                  // Set up on another page of the admin (a calendar link, a screen): one press there, no article to read.
                  const where = whereSetUp(dep);
                  if (where && 'href' in where) {
                    return (
                      <p className="m-0">
                        <a className="hda-btn hda-btn--sm" href={where.href}>{t('admin.features.walk.setUpThere', { what: inSentence(dep) })}</a>
                      </p>
                    );
                  }
                  // A setting on the device itself (a TV's developer mode) is not "in Home Assistant".
                  const elsewhere = dep.kind === 'hardware' || dep.kind === 'device_app';
                  return (
                    <p className="m-0 text-sm">
                      {elsewhere ? t('admin.features.walk.onDevice') : t('admin.features.walk.inHa')}{' '}
                      {need.help ? <HelpLink article={need.help}>{t('admin.features.howToSetUp', { what: inSentence(dep) })}</HelpLink> : null}
                    </p>
                  );
                })()}
              </li>
            );
          })}
        </ol>
      )}
      <div className="hda-row flex-wrap gap-sm">
        {!ready ? (
          <Button
            state={checking ? 'loading' : 'idle'}
            onClick={async () => {
              setChecking(true);
              await refreshFeatures();
              setChecking(false);
            }}
          >
            {checking ? t('admin.features.walk.checking') : t('admin.features.walk.checkAgain')}
          </Button>
        ) : null}
        <Button variant={ready ? 'primary' : 'quiet'} onClick={onClose}>{ready ? t('admin.features.walk.close') : t('admin.features.walk.later')}</Button>
      </div>
    </section>
  );
}
