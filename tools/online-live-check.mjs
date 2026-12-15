// 上线后单独执行 npm run check:online。只读正式站，输出状态与条数，不提交测试成绩。
import { dailyChallenge, weeklyChallenge } from '../js/data/challenges.js';
import { fetchTop, fetchDaily, fetchChallenges, fetchRecords } from '../js/ui/online.js';

const checks = [
  ['王朝榜', fetchTop()],
  ['挑战殿堂', fetchChallenges()],
  ['挑战战绩', fetchRecords()],
  ['日榜', fetchDaily('daily', dailyChallenge().dailyKey)],
  ['周榜', fetchDaily('weekly', weeklyChallenge().weeklyKey)],
];
for (const [name, pending] of checks) {
  const result = await pending;
  if (result.online) console.log('✓', name, (result.top || result.records).length, '条');
  else {
    console.error('✗', name, result.msg);
    process.exitCode = 1;
  }
}
