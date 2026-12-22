// 临场布置双人挡拆。本节有效；不进存档、不进默认快进。
import { isShooter } from './ratings.js';

export const PAIR_INTERVAL = 4;

export function pairStyle(p) {
  return isShooter(p) ? 'pop' : 'roll';
}

export function pairStyleLabel(style) {
  return style === 'pop' ? '外弹三分' : '顺下攻筐';
}

export function configurePair(game, handlerId, partnerId) {
  if (!handlerId || !partnerId || handlerId === partnerId ||
    ![handlerId, partnerId].every((id) => game.onCourt.us.includes(id))) {
    game.pairCall = null;
    return null;
  }
  return (game.pairCall = { quarter: game.q, handlerId, partnerId, eligible: 0 });
}

export function readPair(game, side, offense) {
  const call = game.pairCall;
  if (!call || game.q !== call.quarter || game.clutch || side !== 'us') return null;
  const handler = offense.find((p) => p.id === call.handlerId);
  const partner = offense.find((p) => p.id === call.partnerId);
  if (!handler || !partner) return null;
  if (call.eligible++ % PAIR_INTERVAL !== 0) return null;
  return { handler, partner, style: pairStyle(partner) };
}
