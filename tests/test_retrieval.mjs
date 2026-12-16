// 检索回归测试：node tests/test_retrieval.mjs
// 目标：命中率 >= 0.85，且 3 条"文档外问题"必须走兜底（不编造答案）。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Retrieval } from '../assets/retrieval.js';

const root = new URL('..', import.meta.url).pathname;
const kbDir = join(root, 'data', 'kb');
const files = readdirSync(kbDir).filter((f) => f.endsWith('.json')).sort();
const entries = files.flatMap((f) => JSON.parse(readFileSync(join(kbDir, f), 'utf8')));

const evalPath = join(root, 'tests', 'eval_questions.json');
if (!existsSync(evalPath)) throw new Error('缺少评测集');
const cases = JSON.parse(readFileSync(evalPath, 'utf8'));

const verbose = process.argv.includes('--verbose');
const retrieval = new Retrieval(entries);

let passed = 0;
let fallbackTotal = 0;
let fallbackPassed = 0;
const failures = [];

for (const testCase of cases) {
  const { best, matches, confident } = retrieval.search(testCase.q);
  if (testCase.expect === null) {
    fallbackTotal++;
    const ok = !confident;
    if (ok) fallbackPassed++;
    else failures.push(`${testCase.q} → 应为兜底，实际命中 ${best.entry.id} (${best.score.toFixed(2)})`);
    if (verbose) {
      console.log(`[off-topic] ${testCase.q}\n  top: ${best.entry.id} ${best.score.toFixed(2)} confident=${confident}`);
    }
    continue;
  }
  const ok = confident && testCase.expect.includes(best.entry.id) &&
    !(testCase.not || []).includes(best.entry.id);
  if (ok) passed++;
  else failures.push(`${testCase.q} → 期望 ${testCase.expect.join('/')}，实际 ${best.entry.id} (${best.score.toFixed(2)})`);
  if (verbose) {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${testCase.q}`);
    for (const m of matches) console.log(`   ${m.score.toFixed(2)}  ${m.entry.id}`);
  }
}

const total = cases.length - fallbackTotal;
const accuracy = passed / total;

// 防止"选项点了又回到选项"的死循环：每个选项的问题必须命中该选项本身
let optionChecks = 0;
for (const entry of entries) {
  for (const optionId of entry.options || []) {
    const option = entries.find((item) => item.id === optionId);
    if (!option) continue;
    for (const field of ['question_en', 'question_zh']) {
      optionChecks++;
      const { best } = retrieval.search(option[field]);
      if (best.entry.id !== optionId) {
        failures.push(`选项回环：${entry.id} → ${optionId}，实际命中 ${best.entry.id}（${field}）`);
      }
    }
  }
}

console.log(`知识条目：${entries.length}`);
console.log(`命中率：${passed}/${total} = ${(accuracy * 100).toFixed(1)}%`);
console.log(`兜底正确：${fallbackPassed}/${fallbackTotal}`);
if (failures.length) {
  console.log('\n未通过：');
  for (const f of failures) console.log(' - ' + f);
}

const ok = accuracy >= 0.85 && fallbackPassed === fallbackTotal;
console.log(ok ? '\n结果：PASS' : '\n结果：FAIL');
process.exit(ok ? 0 : 1);
