import { ECONOMY } from '../config/economy.js';
import * as ledgerService from './ledgerService.js';
import { Application } from '../models/Application.js';
import { CoinLedger } from '../models/CoinLedger.js';
import { register, getGuards } from './applyGuards.js';

/**
 * Guard for paid tasks: holds coins (ECONOMY.PAID_WORK_STAKE = 30) from the applying student.
 * If insufficient coins, ledgerService.hold throws 409 INSUFFICIENT_COINS.
 *
 * @param {Object} context
 * @param {Object} context.project
 * @param {Object} context.student
 * @param {Object} context.application
 * @param {mongoose.ClientSession} [context.session]
 */
export const paidTaskStakeGuard = async ({ project, student, application, session }) => {
  if (project?.scopeCard?.compensation === 'paid') {
    const stakeAmount = ECONOMY.PAID_WORK_STAKE;
    const studentId = student._id || student.id || student.sub;
    const appId = String(application._id || application.id);

    await ledgerService.hold(
      studentId,
      stakeAmount,
      'paid_stake',
      appId,
      { projectId: project._id },
      session ? { session } : {}
    );

    application.stakeCoins = stakeAmount;
  }
};

/**
 * Registers paidTaskStakeGuard with the applyGuards registry if not already registered.
 */
export const registerPaidStakeGuard = () => {
  const currentGuards = getGuards();
  if (!currentGuards.includes(paidTaskStakeGuard)) {
    register(paidTaskStakeGuard);
  }
};

/**
 * Retrieves student's active, released, and forfeited stakes.
 *
 * @param {string|mongoose.Types.ObjectId} studentId
 * @returns {Promise<{ active: Array, released: Array, forfeited: Array, totalHeld: number, totalReleased: number, totalForfeited: number }>}
 */
export const getMyStakes = async (studentId) => {
  const holds = await CoinLedger.find({
    userId: studentId,
    type: 'hold',
    reason: 'paid_stake',
  }).sort({ createdAt: -1 });

  if (holds.length === 0) {
    return {
      active: [],
      released: [],
      forfeited: [],
      totalHeld: 0,
      totalReleased: 0,
      totalForfeited: 0,
    };
  }

  const appIds = holds.map((h) => h.refId);
  const [applications, settlements] = await Promise.all([
    Application.find({ _id: { $in: appIds } })
      .populate('projectId', 'scopeCard.title scopeCard.compensation scopeCard.amountInr')
      .lean(),
    CoinLedger.find({
      userId: studentId,
      refId: { $in: appIds },
      type: { $in: ['release', 'forfeit'] },
    }).lean(),
  ]);

  const appMap = new Map(applications.map((a) => [a._id.toString(), a]));
  const settlementMap = new Map(settlements.map((s) => [s.refId, s]));

  const active = [];
  const released = [];
  const forfeited = [];

  for (const hold of holds) {
    const appId = hold.refId;
    const app = appMap.get(appId);
    const settlement = settlementMap.get(appId);
    const amount = Math.abs(hold.delta);

    const stakeItem = {
      id: hold._id.toString(),
      applicationId: appId,
      projectId: app?.projectId?._id?.toString() || app?.projectId || null,
      projectTitle: app?.projectId?.scopeCard?.title || 'Unknown Project',
      amount,
      createdAt: hold.createdAt,
    };

    if (settlement?.type === 'release') {
      released.push({
        ...stakeItem,
        status: 'released',
        releasedAt: settlement.createdAt,
      });
    } else if (settlement?.type === 'forfeit') {
      forfeited.push({
        ...stakeItem,
        status: 'forfeited',
        forfeitedAt: settlement.createdAt,
      });
    } else {
      active.push({
        ...stakeItem,
        status: 'active',
      });
    }
  }

  return {
    active,
    released,
    forfeited,
    totalHeld: active.reduce((sum, s) => sum + s.amount, 0),
    totalReleased: released.reduce((sum, s) => sum + s.amount, 0),
    totalForfeited: forfeited.reduce((sum, s) => sum + s.amount, 0),
  };
};

export default {
  paidTaskStakeGuard,
  registerPaidStakeGuard,
  getMyStakes,
};
