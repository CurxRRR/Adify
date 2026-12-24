import {
  drive,
  designDrivers,
  changedParts,
  type Driver,
} from './design-drivers.ts';
import {
  resolveParts,
  validateModel,
  type BuildControl,
  type DesignCategory,
  type Model,
  type Part,
} from './primitive-model.ts';
import { radialArray } from './design-study.ts';
import { boundedDrivers } from './modeling-plan.ts';

// A draft remembers the scope and the displayed unit at the time of entry.
// Changing the selection or calibration must not redirect an earlier edit.
export type ParameterEdit = {
  id: string;
  target: string;
  label: string;
  scope: string[];
  text: string;
  factor: number;
};
export const inScope = (a: string[], b: string[]) =>
  a === b || (a.length === b.length && a.every((id, i) => id === b[i]));
export function updateEdits(
  edits: ParameterEdit[],
  d: Driver,
  scope: string[],
  text: string | null,
  factor: number,
) {
  const rest = edits.filter((e) => !(e.id === d.id && inScope(e.scope, scope)));
  return text === null
    ? rest
    : [
        ...rest,
        { id: d.id, target: d.targets[0], label: d.label, scope, text, factor },
      ];
}
export function liveDrivers(
  m: Model,
  world: Part[],
  category: DesignCategory,
  scope: string[],
  control?: BuildControl,
) {
  return boundedDrivers(
    designDrivers(m, world, category, radialArray(world), scope),
    control,
  );
}

// Solve topology first, then sizes and finally spacing. E.g. changing 18 fins
// to 12 and setting a new pitch must give the same result in either UI order.
function priority(id: string) {
  if (id === 'repeat' || id === 'stage-count') return -1;
  if (id === 'pitch' || id.endsWith('-pcd')) return 1;
  if (id === 'fin-thickness' || id.endsWith('-bolts')) return 2;
  return 0;
}
// During a drag, each input is replaced rather than mutated. Reusing only an
// unchanged prefix avoids rebuilding all preceding assemblies on each tick.
type SolvedEdit = {
  source: Model;
  category: DesignCategory;
  control?: BuildControl;
  model: Model;
  world: Part[];
  driver: Driver;
  value: number;
};
const cache = new WeakMap<ParameterEdit, SolvedEdit>();
export function solveParameters(
  source: Model,
  base: Part[],
  category: DesignCategory,
  edits: ParameterEdit[],
  control?: BuildControl,
) {
  let model = source,
    world = base;
  const applied: { edit: ParameterEdit; driver: Driver; value: number }[] = [];
  const issues: { edit: ParameterEdit; reason: string }[] = [];
  for (const edit of [...edits].sort(
    (a, b) => priority(a.id) - priority(b.id),
  )) {
    try {
      const prior = cache.get(edit);
      if (
        prior?.source === model &&
        prior.category === category &&
        prior.control === control
      ) {
        model = prior.model;
        world = prior.world;
        applied.push({ edit, driver: prior.driver, value: prior.value });
        continue;
      }
      const d = liveDrivers(model, world, category, edit.scope, control).find(
        (p) => p.id === edit.id && p.targets[0] === edit.target,
      );
      if (!d) throw Error('当前构成不再支持这个参数，请还原或调整先前参数。');
      const value = Number(edit.text) / edit.factor;
      if (!edit.text.trim() || !Number.isFinite(value))
        throw Error('请输入有效数值。');
      if (Math.abs(value - d.value) < 1e-10) continue;
      const next = drive(model, d, value);
      validateModel(next);
      world = resolveParts(next.parts);
      cache.set(edit, {
        source: model,
        category,
        control,
        model: next,
        world,
        driver: d,
        value,
      });
      model = next;
      applied.push({ edit, driver: d, value });
    } catch (e) {
      issues.push({
        edit,
        reason: e instanceof Error ? e.message : '参数冲突。',
      });
    }
  }
  const changed =
    model === source ? new Set<string>() : changedParts(base, world);
  const targets = new Set(applied.flatMap((a) => a.driver.targets));
  // Don't save two incompatible requests for the same dimension. For example
  // "motor length" and a generic edit of that motor's local height overlap.
  const reviewed = new Map<string, Driver[]>();
  function finalDrivers(scope: string[]) {
    const key = JSON.stringify(scope);
    let list = reviewed.get(key);
    if (!list) {
      list = liveDrivers(model, world, category, scope);
      reviewed.set(key, list);
    }
    return list;
  }
  if (applied.length > 1)
    for (const { edit, value } of applied) {
      const actual = finalDrivers(edit.scope).find(
        (d) => d.id === edit.id && d.targets[0] === edit.target,
      );
      if (
        !actual ||
        Math.abs(actual.value - value) > 1e-6 * Math.max(1, Math.abs(value))
      )
        issues.push({ edit, reason: '与其他参数冲突，请撤回或调整其中一项。' });
    }
  // Topology edits may change a *different* constrained value (e.g. fin pitch).
  // An explicit, confirmed bound also applies to such indirect changes.
  let conflict = '';
  if (control && model !== source) {
    const chosen = finalDrivers([]).find(
      (d) => d.id === control.id && d.targets[0] === control.target,
    );
    if (
      chosen &&
      (chosen.value < control.min - 1e-8 || chosen.value > control.max + 1e-8)
    )
      conflict =
        '联动后的「' +
        control.label +
        '」超出确认范围 ' +
        control.min +
        ' – ' +
        control.max +
        ' ' +
        control.unit +
        '。';
  }
  const error = issues.length
    ? issues[0].edit.label + '：' + issues[0].reason
    : conflict;
  return { model, world, changed, applied, targets, issues, error };
}
