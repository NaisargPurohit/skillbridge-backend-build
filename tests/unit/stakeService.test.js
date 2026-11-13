import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { User } from '../../src/models/User.js';
import { CoinLedger } from '../../src/models/CoinLedger.js';
import { Application } from '../../src/models/Application.js';
import { Project } from '../../src/models/Project.js';
import { paidTaskStakeGuard, getMyStakes } from '../../src/services/stakeService.js';
import { ECONOMY } from '../../src/config/economy.js';

describe('Unit: Paid Task Coin Stake Service (stakeService.js)', () => {
  let mongoReplSet;
  let testStudent;

  beforeAll(async () => {
    mongoReplSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongoReplSet.getUri());
    await User.init();
    await CoinLedger.init();
    await Application.init();
    await Project.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoReplSet.stop();
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await CoinLedger.deleteMany({});
    await Application.deleteMany({});
    await Project.deleteMany({});

    testStudent = await User.create({
      name: 'Stake Student',
      email: 'student.stake@test.edu',
      passwordHash: 'dummyhash1234567890',
      role: 'student',
      coinBalance: 50,
    });
  });

  describe('paidTaskStakeGuard', () => {
    it('does nothing when project compensation is volunteer', async () => {
      const project = {
        _id: new mongoose.Types.ObjectId(),
        scopeCard: { compensation: 'volunteer' },
      };
      const application = { _id: new mongoose.Types.ObjectId(), stakeCoins: 0 };

      await paidTaskStakeGuard({ project, student: testStudent, application });

      expect(application.stakeCoins).toBe(0);
      const user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(50);
      const ledgerCount = await CoinLedger.countDocuments();
      expect(ledgerCount).toBe(0);
    });

    it('holds exactly 30 coins for paid tasks and sets application.stakeCoins', async () => {
      const project = {
        _id: new mongoose.Types.ObjectId(),
        scopeCard: { compensation: 'paid', amountInr: 1000 },
      };
      const application = { _id: new mongoose.Types.ObjectId(), stakeCoins: 0 };

      await paidTaskStakeGuard({ project, student: testStudent, application });

      expect(application.stakeCoins).toBe(ECONOMY.PAID_WORK_STAKE);
      const user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(50 - ECONOMY.PAID_WORK_STAKE);

      const holdEntry = await CoinLedger.findOne({
        userId: testStudent._id,
        type: 'hold',
        reason: 'paid_stake',
      });
      expect(holdEntry).toBeTruthy();
      expect(holdEntry.delta).toBe(-30);
    });

    it('throws 409 INSUFFICIENT_COINS if student balance is lower than stake amount', async () => {
      await User.findByIdAndUpdate(testStudent._id, { coinBalance: 20 });
      const project = {
        _id: new mongoose.Types.ObjectId(),
        scopeCard: { compensation: 'paid', amountInr: 1000 },
      };
      const application = { _id: new mongoose.Types.ObjectId(), stakeCoins: 0 };

      await expect(
        paidTaskStakeGuard({ project, student: testStudent, application })
      ).rejects.toMatchObject({
        status: 409,
        code: 'INSUFFICIENT_COINS',
      });

      const user = await User.findById(testStudent._id);
      expect(user.coinBalance).toBe(20);
    });
  });

  describe('getMyStakes', () => {
    it('returns empty groups and zero totals when student has no stakes', async () => {
      const res = await getMyStakes(testStudent._id);
      expect(res).toEqual({
        active: [],
        released: [],
        forfeited: [],
        totalHeld: 0,
        totalReleased: 0,
        totalForfeited: 0,
      });
    });
  });
});
