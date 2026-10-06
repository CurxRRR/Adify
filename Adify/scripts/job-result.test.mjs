import test from 'node:test';
import assert from 'node:assert/strict';
import { assertJobCompleted } from '../lib/job-result.ts';

void test('queued or incomplete jobs cannot be reported as complete', () => {
  assert.throws(() => assertJobCompleted({ id: 'JOB-F5AD496B', status: 'staged' }), /仅进入队列/);
  for (const job of [{ id: '1' }, { id: '1', status: 'executed', executedCount: 0 }, { id: '1', status: 'built' }, { id: '1', status: 'planned', code: ' ' }, { id: '1', status: 'error', code: 'partial' }]) {
    assert.throws(() => assertJobCompleted(job), /尚未完成/);
  }
});
void test('verified model and plan results are accepted', () => {
  assert.doesNotThrow(() => assertJobCompleted({ id: '3', status: 'executed', executedCount: 2 }));
  assert.doesNotThrow(() => assertJobCompleted({ id: '1', status: 'built', modelFile: 'model.3dm' }));
  assert.doesNotThrow(() => assertJobCompleted({ id: '2', status: 'planned', code: 'plan' }));
});
