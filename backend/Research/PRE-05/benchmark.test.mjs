import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex, cleanTasks, metrics } from './benchmark.mjs';

const read = name => JSON.parse(readFileSync(new URL(`./${name}.json`, import.meta.url), 'utf8'));
const tasks = read('tasks');

test('precision keeps k as denominator and recall counts all relevant items', () => {
    const result = metrics(['unknown', 'a'], { a: 2, b: 1 });
    assert.equal(result.precision, 0.2);
    assert.equal(result.recall, 0.5);
    assert.ok(result.ndcg > 0 && result.ndcg < 1);
    assert.equal(metrics(['a', 'b'], { a: 2, b: 1 }).ndcg, 1);
    assert.deepEqual(metrics([], {}), { precision: 0, recall: 0, ndcg: 0 });
});

test('the sample preserves valid tasks and rejects all intentionally bad records', () => {
    const { tasks: cleaned, rejected } = cleanTasks([...tasks, ...read('invalid')]);
    assert.equal(cleaned.length, 126);
    assert.equal(rejected.length, 5);
    assert.equal(new Set(rejected.map(row => row.reason)).size, 4);
    const ids = new Set(cleaned.map(task => task.id));
    for (const query of read('queries'))
        for (const id of Object.keys(read('judgments')[query.id])) assert.ok(ids.has(id));
});

for (const method of ['tfidf', 'bm25']) {
    test(`${method} supports empty, unknown and matching queries`, () => {
        const search = buildIndex(tasks, method);
        for (const query of ['', '   ', '😀', 'zzznosuchword']) assert.deepEqual(search(query), []);
        assert.ok(search('Recover account with a reset link').includes('SYN-01-2'));
    });
}
