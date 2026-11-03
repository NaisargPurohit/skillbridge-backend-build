import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Notification } from '../../src/models/Notification.js';
import * as notificationService from '../../src/services/notificationService.js';

describe('Unit: Notification Service (services/notificationService.js)', () => {
  let mongoServer;
  const userAId = new mongoose.Types.ObjectId();
  const userBId = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Notification.init();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Notification.deleteMany({});
  });

  describe('notify()', () => {
    test('creates and returns a notification document', async () => {
      const doc = await notificationService.notify(userAId, {
        type: 'test.event',
        title: 'Test Title',
        message: 'Test Message',
        link: '/test',
      });

      expect(doc).toBeTruthy();
      expect(doc.userId.toString()).toBe(userAId.toString());
      expect(doc.type).toBe('test.event');
      expect(doc.title).toBe('Test Title');
      expect(doc.message).toBe('Test Message');
      expect(doc.link).toBe('/test');
      expect(doc.readAt).toBeNull();
    });

    test('never throws when required fields are missing; logs and returns null', async () => {
      const result1 = await notificationService.notify(null, {
        type: 'test',
        title: 'Title',
        message: 'Msg',
      });
      expect(result1).toBeNull();

      const result2 = await notificationService.notify(userAId, {
        type: '',
        title: 'Title',
        message: 'Msg',
      });
      expect(result2).toBeNull();
    });
  });

  describe('list() and unreadCount()', () => {
    beforeEach(async () => {
      await notificationService.notify(userAId, {
        type: 'event.1',
        title: 'Title 1',
        message: 'Message 1',
      });
      const doc2 = await notificationService.notify(userAId, {
        type: 'event.2',
        title: 'Title 2',
        message: 'Message 2',
      });
      await notificationService.notify(userBId, {
        type: 'event.3',
        title: 'Title 3',
        message: 'Message 3',
      });

      // Mark one notification for userA as read
      await notificationService.markRead(userAId, doc2.id);
    });

    test('list returns all notifications for a user in reverse chronological order', async () => {
      const res = await notificationService.list(userAId);
      expect(res.total).toBe(2);
      expect(res.items).toHaveLength(2);
      expect(res.items[0].type).toBe('event.2');
      expect(res.items[1].type).toBe('event.1');
    });

    test('list filters by unreadOnly', async () => {
      const res = await notificationService.list(userAId, { unreadOnly: true });
      expect(res.total).toBe(1);
      expect(res.items).toHaveLength(1);
      expect(res.items[0].type).toBe('event.1');
    });

    test('unreadCount returns correct count of unread notifications', async () => {
      const countA = await notificationService.unreadCount(userAId);
      expect(countA).toBe(1);

      const countB = await notificationService.unreadCount(userBId);
      expect(countB).toBe(1);
    });
  });

  describe('markRead() and markAllRead()', () => {
    let notifA;

    beforeEach(async () => {
      notifA = await notificationService.notify(userAId, {
        type: 'test',
        title: 'Unread 1',
        message: 'Msg 1',
      });
      await notificationService.notify(userAId, {
        type: 'test',
        title: 'Unread 2',
        message: 'Msg 2',
      });
    });

    test('markRead marks an unread notification with readAt timestamp', async () => {
      const updated = await notificationService.markRead(userAId, notifA.id);
      expect(updated.readAt).toBeInstanceOf(Date);

      const count = await notificationService.unreadCount(userAId);
      expect(count).toBe(1);
    });

    test('markRead rejects cross-user access with 404 NOTIFICATION_NOT_FOUND', async () => {
      await expect(
        notificationService.markRead(userBId, notifA.id)
      ).rejects.toMatchObject({
        status: 404,
        code: 'NOTIFICATION_NOT_FOUND',
      });
    });

    test('markAllRead marks all unread notifications for a user as read', async () => {
      const res = await notificationService.markAllRead(userAId);
      expect(res.updatedCount).toBe(2);

      const count = await notificationService.unreadCount(userAId);
      expect(count).toBe(0);
    });
  });
});
