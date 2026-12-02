import type { ShaderEffectType } from '../types/qamar';
import { SHADER_EFFECT_CATALOG } from '../engine/shaderFilters';
import { t } from './index';

/** Localized shader name: 'catalog' = short name, 'full' = long name, 'tag' = use-case tag. */
export function shaderLabel(type: ShaderEffectType, variant: 'catalog' | 'full' | 'tag' = 'full'): string {
  const meta = SHADER_EFFECT_CATALOG[type];
  return t(variant === 'catalog' ? meta.catalogLabel : variant === 'tag' ? meta.shortTag : meta.label);
}

/** Localized shader parameter label. */
export function shaderParamLabel(label: string): string {
  return t(label);
}
