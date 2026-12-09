import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const scale = new Set([0, 0.5, 1, 2, 3, 5, 8, 13, 20, 40, 100]);
export function cleanTasks(records) {
    const tasks = [];
    const rejected = [];
    const ids = new Set();
    for (const task of records) {
        let reason;
        if (!task.id?.trim() || !task.title?.trim() || !task.description?.trim()) reason = 'missing fields';
        else if (!scale.has(task.storyPoints)) reason = 'invalid SP';
        else if (!URL.canParse(task.url) || !['http:', 'https:'].includes(new URL(task.url).protocol)) reason = 'invalid URL';
        else if (ids.has(task.id)) reason = 'duplicate ID';
        if (reason) rejected.push({ id: task.id, reason });
        else {
            ids.add(task.id);
            tasks.push(task);
        }
    }
    return { tasks, rejected };
}

function frequencies(text) {
    const counts = new Map();
    for (const token of text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
        counts.set(token, (counts.get(token) ?? 0) + 1);
    return counts;
}

export function buildIndex(tasks, method) {
    if (!['tfidf', 'bm25'].includes(method)) throw new Error('Unknown ranking method');
    const df = new Map();
    const documents = tasks.map(task => {
        const terms = frequencies(`${task.title} ${task.description} ${task.tags.join(' ')} ${task.component}`);
        for (const term of terms.keys()) df.set(term, (df.get(term) ?? 0) + 1);
        return { id: task.id, terms, length: [...terms.values()].reduce((sum, count) => sum + count, 0) };
    });
    const averageLength = documents.reduce((sum, doc) => sum + doc.length, 0) / documents.length;
    const idf = term => Math.log(1 + (documents.length - df.get(term) + 0.5) / (df.get(term) + 0.5));
    const weight = (term, count) => (1 + Math.log(count)) * idf(term);
    function norm(terms) {
        return Math.sqrt([...terms].reduce((sum, [term, count]) => sum + weight(term, count) ** 2, 0));
    }
    if (method === 'tfidf') for (const doc of documents) doc.norm = norm(doc.terms);

    return (text, limit = 5) => {
        const query = new Map([...frequencies(text)].filter(([term]) => df.has(term)));
        if (query.size === 0) return [];
        const queryNorm = method === 'tfidf' ? norm(query) : 1;
        const k1 = 1.2;
        const b = 0.75;
        return documents.map(doc => {
            let score = 0;
            for (const [term, count] of query) {
                const tf = doc.terms.get(term);
                if (!tf) continue;
                score += method === 'tfidf'
                    ? weight(term, count) * weight(term, tf) / (queryNorm * doc.norm)
                    : idf(term) * tf * (k1 + 1) / (tf + k1 * (1 - b + b * doc.length / averageLength));
            }
            return { id: doc.id, score };
        }).filter(result => result.score > 0)
            .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
            .slice(0, limit).map(result => result.id);
    };
}

export function metrics(ranking, judgments, k = 5) {
    const top = ranking.slice(0, k);
    const grades = top.map(id => judgments[id] ?? 0);
    const relevant = Object.values(judgments).filter(grade => grade > 0);
    const hits = grades.filter(grade => grade > 0).length;
    const dcg = scores => scores.reduce((sum, grade, index) => sum + (2 ** grade - 1) / Math.log2(index + 2), 0);
    const ideal = dcg(relevant.sort((a, b) => b - a).slice(0, k));
    return { precision: hits / k, recall: relevant.length ? hits / relevant.length : 0,
        ndcg: ideal ? dcg(grades) / ideal : 0 };
}

function run() {
    const read = name => JSON.parse(readFileSync(new URL(`./${name}.json`, import.meta.url), 'utf8'));
    const { tasks, rejected } = cleanTasks([...read('tasks'), ...read('invalid')]);
    const queries = read('queries');
    const judgments = read('judgments');
    console.log(`Indexed tasks: ${tasks.length}. Queries: ${queries.length}. Rejected: ${JSON.stringify(rejected)}`);
    for (const method of ['tfidf', 'bm25']) {
        const indexStart = performance.now();
        const search = buildIndex(tasks, method);
        const buildMs = performance.now() - indexStart;
        const results = queries.map(query => {
            const start = performance.now();
            const ids = search(query.text);
            return { query: query.id, ids, ms: performance.now() - start, ...metrics(ids, judgments[query.id]) };
        });
        const average = field => results.reduce((sum, row) => sum + row[field], 0) / results.length;
        const ordered = [...results].sort((a, b) => b.ndcg - a.ndcg);
        console.log(JSON.stringify({ method, precisionAt5: average('precision'), recallAt5: average('recall'),
            ndcgAt5: average('ndcg'), buildMs, meanSearchMs: average('ms'),
            best: ordered[0], worst: ordered.at(-1) }, null, 2));
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
