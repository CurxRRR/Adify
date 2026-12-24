import test from 'node:test';
import assert from 'node:assert/strict';
import { pumpCase, radialCase } from '../lib/primitive-cases.ts';
import { driversFor } from '../lib/modeling-plan.ts';
import { localReply, suggestions } from '../lib/workbench-commands.ts';
import { validateModel } from '../lib/primitive-model.ts';

const scope = (item) => ({
  model: item.project.snapshots.at(-1).model,
  ids: [],
});
const param = (model, id) => driversFor(model).find((d) => d.id === id)?.value;

await test('offline prompts propose real changes, never mutate a source, and report the right units', () => {
  for (const c of [pumpCase, radialCase]) {
    const original = scope(c),
      before = JSON.stringify(original.model);
    const examples = suggestions(original);
    assert.equal(examples.length, 3);
    for (const sentence of examples) {
      const reply = localReply(original, sentence);
      assert.equal(reply.type, 'proposal', sentence);
      assert.ok(reply.differences.length > 0);
      validateModel(reply.model);
    }
    assert.equal(JSON.stringify(original.model), before);
    assert.match(
      localReply(original, '参数列表').question,
      new RegExp(driversFor(original.model).length + ' 项'),
    );
  }
});
await test('one message can operate multiple components, including changing an array count', () => {
  const proposal = localReply(
    scope(pumpCase),
    '将泵改成六级，级距调整为 0.62 u',
  );
  assert.equal(proposal.type, 'proposal');
  assert.equal(param(proposal.model, 'stage-count'), 6);
  assert.equal(param(proposal.model, 'stage-length'), 0.62);
  assert.equal(proposal.model.parts.length, 2422);
  const engine = localReply(
    scope(radialCase),
    '把每缸散热片改成 12 片\n摇臂罩外倾角改为 20 度',
  );
  assert.equal(param(engine.model, 'repeat'), 12);
  assert.equal(param(engine.model, 'rocker-angle'), 20);
  assert.equal(engine.model.parts.length, 1429);
});
await test('scoped chat does not accidentally edit other cylinder banks', () => {
  const s = scope(radialCase);
  s.ids = s.model.groups.find((g) => g.id === 'c0').partIds;
  const proposal = localReply(s, '缸径改为 1.25');
  assert.equal(
    proposal.model.parts.find((p) => p.id === 'c0-001').size[0],
    1.25,
  );
  const outside = (p) => !s.ids.includes(p.id);
  assert.deepEqual(
    proposal.model.parts.filter(outside),
    s.model.parts.filter(outside),
  );
  assert.equal(localReply(s, '把泵改为六级').type, 'question');
});
await test('unsupported or conflicting instructions never result in a partial proposal', () => {
  const s = scope(pumpCase);
  assert.equal(
    localReply(s, '级距改为0.6，同时修改不存在的参数').type,
    'question',
  );
  assert.match(localReply(s, '泵级数范围').question, /2 级 至 8 级/);
  assert.throws(() => localReply(s, '级距改为62毫米'), /标定/);
  assert.throws(() => localReply(s, '级距设为1'), /范围/);
  assert.throws(() => localReply(s, '级数改为4.5级'), /整数/);
  s.model = { ...s.model, design: { mmPerUnit: 100 } };
  assert.equal(
    param(localReply(s, '级距设为62mm').model, 'stage-length'),
    0.62,
  );
  assert.equal(
    param(localReply(s, '级距设为0.62u').model, 'stage-length'),
    0.62,
  );
  assert.throws(() => localReply(s, '表针偏角改成20mm'), /使用/);
});
