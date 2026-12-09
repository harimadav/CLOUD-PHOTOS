import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseListQuery,
  trashUserMedia,
  restoreUserMedia,
  permanentlyDeleteUserMedia,
} from '../../src/services/mediaMetadataService.js';
import {
  deleteTelegramMessage,
  TelegramDeletionError,
} from '../../src/integrations/telegram/telegramDeletionService.js';

const MEDIA_ID = '84485027-935c-4903-992b-587c7119ccc4';

test('parseListQuery supports status=active and status=trashed', () => {
  assert.equal(parseListQuery({}).status, 'active');
  assert.equal(parseListQuery({ status: 'trashed' }).status, 'trashed');
  assert.throws(
    () => parseListQuery({ status: 'deleting' }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_STATUS'
  );
});

test('trashUserMedia sets trashed status and 48h purge_at', async () => {
  const fakeDb = {
    from: () => ({
      update: (payload) => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: MEDIA_ID,
                    file_name: 'photo.png',
                    media_type: 'photo',
                    mime_type: 'image/png',
                    file_size: 100,
                    file_extension: 'png',
                    is_favorite: true,
                    status: payload.status,
                    trashed_at: payload.trashed_at,
                    purge_at: payload.purge_at,
                    created_at: '2026-12-03T00:00:00Z',
                    updated_at: '2026-12-03T00:00:00Z',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const item = await trashUserMedia({ userId: 'u1', mediaId: MEDIA_ID }, fakeDb);
  assert.equal(item.status, 'trashed');
  assert.equal(item.is_favorite, true);
  assert.ok(item.trashed_at);
  assert.ok(item.purge_at);
  const diffMs = new Date(item.purge_at).getTime() - new Date(item.trashed_at).getTime();
  assert.equal(diffMs, 48 * 60 * 60 * 1000);
});

test('restoreUserMedia restores trashed media to active and clears timestamps', async () => {
  const fakeDb = {
    from: () => ({
      update: (payload) => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: MEDIA_ID,
                    file_name: 'photo.png',
                    media_type: 'photo',
                    mime_type: 'image/png',
                    file_size: 100,
                    file_extension: 'png',
                    is_favorite: true,
                    status: payload.status,
                    trashed_at: payload.trashed_at,
                    purge_at: payload.purge_at,
                    created_at: '2026-12-03T00:00:00Z',
                    updated_at: '2026-12-03T00:00:00Z',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const item = await restoreUserMedia({ userId: 'u1', mediaId: MEDIA_ID }, fakeDb);
  assert.equal(item.status, 'active');
  assert.equal(item.trashed_at, null);
  assert.equal(item.purge_at, null);
});

test('permanentlyDeleteUserMedia aborts Supabase deletion when Telegram deletion fails', async () => {
  let deletedFromDb = false;
  const fakeDb = {
    from: (table) => {
      if (table === 'media') {
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: MEDIA_ID,
                        telegram_channel_id: '5906319314',
                        telegram_message_id: '4',
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
          delete: () => {
            deletedFromDb = true;
            return { eq: () => ({ eq: async () => ({ error: null }) }) };
          },
        };
      }
      return {};
    },
  };

  await assert.rejects(
    () =>
      permanentlyDeleteUserMedia({ userId: 'u1', mediaId: MEDIA_ID }, fakeDb, {
        deleteTelegramMessage: async () => {
          throw new TelegramDeletionError('Telegram rate limit: wait 60s', {
            code: 'TELEGRAM_FLOOD_WAIT',
            retryAfterSeconds: 60,
          });
        },
      }),
    (err) => err.statusCode === 429 && err.code === 'TELEGRAM_FLOOD_WAIT'
  );
  assert.equal(deletedFromDb, false);
});

test('deleteTelegramMessage treats MESSAGE_ID_INVALID as idempotent deletion', async () => {
  const res = await deleteTelegramMessage(
    { telegramChannelId: '5906319314', telegramMessageId: '4' },
    {
      getTelegramClient: async () => ({
        getEntity: async () => ({ id: '1' }),
        deleteMessages: async () => {
          throw new Error('MESSAGE_ID_INVALID');
        },
      }),
    }
  );
  assert.equal(res.deleted, true);
  assert.equal(res.alreadyMissing, true);
});

test('permanentlyDeleteUserMedia rejects active media with 409 INVALID_STATE', async () => {
  const fakeDb = {
    from: () => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: MEDIA_ID, status: 'active' },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  await assert.rejects(
    () => permanentlyDeleteUserMedia({ userId: 'u1', mediaId: MEDIA_ID }, fakeDb),
    (err) => err.statusCode === 409 && err.code === 'INVALID_STATE'
  );
});

test('permanentlyDeleteUserMedia preserves deleting state on Supabase failure and completes on retry', async () => {
  const pastIso = new Date(Date.now() - 60 * 1000).toISOString();
  const state = {
    status: 'trashed',
    purge_at: pastIso,
    telegram_channel_id: '5906319314',
    telegram_message_id: '4',
    deleted: false,
  };
  let failDbDelete = true;

  const fakeDb = {
    from: (table) => {
      if (table === 'media') {
        return {
          update: (payload) => ({
            eq: () => ({
              eq: () => ({
                eq: (_col, expectedStatus) => ({
                  select: () => ({
                    maybeSingle: async () => {
                        if (state.status === expectedStatus && !state.deleted) {
                          state.status = payload.status;
                          return {
                            data: {
                              id: MEDIA_ID,
                              telegram_channel_id: state.telegram_channel_id,
                              telegram_message_id: state.telegram_message_id,
                            },
                            error: null,
                          };
                        }
                        return { data: null, error: null };
                      },
                    }),
                  }),
                }),
              }),
            }),
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: state.deleted
                    ? null
                    : {
                        id: MEDIA_ID,
                        status: state.status,
                        purge_at: state.purge_at,
                        telegram_channel_id: state.telegram_channel_id,
                        telegram_message_id: state.telegram_message_id,
                      },
                  error: null,
                }),
              }),
            }),
          }),
          delete: () => ({
            eq: () => ({
              eq: async () => {
                if (failDbDelete) {
                  return { error: { message: 'db down' } };
                }
                state.deleted = true;
                return { error: null };
              },
            }),
          }),
        };
      }
      if (table === 'album_media') {
        return {
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      return {};
    },
  };

  // First attempt: Telegram succeeds, Supabase media delete fails -> remains 'deleting'
  await assert.rejects(
    () =>
      permanentlyDeleteUserMedia({ userId: 'u1', mediaId: MEDIA_ID }, fakeDb, {
        deleteTelegramMessage: async () => ({ deleted: true, alreadyMissing: false }),
      }),
    (err) => err.statusCode === 500 && err.code === 'DB_ERROR'
  );
  assert.equal(state.status, 'deleting');
  assert.equal(state.deleted, false);

  // Retry: Telegram message already absent -> Supabase cleanup completes
  failDbDelete = false;
  const res = await permanentlyDeleteUserMedia({ userId: 'u1', mediaId: MEDIA_ID }, fakeDb, {
    deleteTelegramMessage: async () => ({ deleted: true, alreadyMissing: true }),
  });
  assert.equal(res.deleted, true);
  assert.equal(state.deleted, true);
});

test('restoreUserMedia rejects restoration when record is already in deleting status', async () => {
  const fakeDb = {
    from: () => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  await assert.rejects(
    () => restoreUserMedia({ userId: 'u1', mediaId: MEDIA_ID }, fakeDb),
    (err) => err.statusCode === 404 && err.code === 'MEDIA_NOT_FOUND'
  );
});
