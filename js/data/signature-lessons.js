import { signatureOf } from './signatures.js';

const lessons={
  glove:'对手出现活球失误，而且抢断确实记在佩顿名下时，手套才会亮起。全场紧逼能制造更多失误机会，并不保证抢断。',
  save:'我方第一投不中、没有正常摘到前板时，仍在冲抢的罗德曼有机会飞身救回球。成功记一次前场篮板，进攻继续。',
  skyhook:'贾巴尔在两分出手时有机会改用天勾，提高命中机会并避开常规封盖判定，不保证投进。',
};
export const lessonFor = p => lessons[signatureOf(p)?.key] || null;
