import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BadRequestException,
  HttpException,
  type INestApplication,
  Logger,
} from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { CombosRepository } from '../src/combos/repositories/combos.repository.js';
import { BusinessProcessContextStore } from '../src/common/context/business-process-context.js';
import { DatabaseService } from '../src/database/database.service.js';
import { StorageConflictError } from '../src/database/storage-errors.js';
import { TricksRepository } from '../src/tricks/repositories/tricks.repository.js';
import { TricksService } from '../src/tricks/services/tricks.service.js';
import { UsersRepository } from '../src/users/repositories/users.repository.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let databaseDirectory: string;
  let databasePath: string;
  let previousDatabasePath: string | undefined;

  beforeEach(async () => {
    databaseDirectory = mkdtempSync(join(tmpdir(), 'penspinning-test-'));
    databasePath = join(databaseDirectory, 'test.sqlite');
    previousDatabasePath = process.env.SQLITE_PATH;
    process.env.SQLITE_PATH = databasePath;
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/version (GET)', async () => {
    const response = await request(app.getHttpServer())
      .get('/version')
      .expect(200)
      .expect('x-business-process-id', /^[0-9a-f-]{36}$/)
      .expect(/^[0-9a-f]{7,}$/);
    process.stdout.write(`Git SHA: ${response.text}\n`);
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('logs 400, 404 and 409 centrally with their business-process IDs', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    await request(app.getHttpServer())
      .post('/users')
      .set('x-business-process-id', 'bad-request-1')
      .send({})
      .expect(400)
      .expect('x-business-process-id', 'bad-request-1');
    await request(app.getHttpServer())
      .get('/missing-route')
      .set('x-business-process-id', 'missing-1')
      .expect(404)
      .expect('x-business-process-id', 'missing-1');
    await request(app.getHttpServer())
      .post('/users')
      .set('x-business-process-id', 'conflict-1')
      .send({ user_id: 'user-1', name: 'Existing' })
      .expect(409)
      .expect('x-business-process-id', 'conflict-1');

    expect(logs).toHaveBeenCalledTimes(3);
    expect(logs.mock.calls.map((call) => call[0])).toEqual([
      '[businessProcessId=bad-request-1] Request failed with status 400',
      '[businessProcessId=missing-1] Request failed with status 404',
      '[businessProcessId=conflict-1] Request failed with status 409',
    ]);
  });

  it('rejects invalid field types as 400 instead of internal errors', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    for (const [path, body] of [
      ['/users', { user_id: 123, name: 'Test' }],
      ['/tricks', { trick_id: 'test', name: 123 }],
      ['/combos', { combo_id: 'test', name: 'Test', steps: [null] }],
      ['/combos', { combo_id: 'test', name: 'Test', trick_ids: [123] }],
      ['/combo-generator', { length: 1, save: true, combo_id: 123 }],
    ] as const) {
      await request(app.getHttpServer())
        .post(path)
        .set('x-business-process-id', 'invalid-field')
        .send(body)
        .expect(400);
    }
    expect(logs).toHaveBeenCalledTimes(5);
    expect(
      logs.mock.calls.every((call) => String(call[0]).includes('status 400')),
    ).toBe(true);
  });

  it('sanitizes parser errors before the interceptor and rejects unsafe IDs', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const response = await request(app.getHttpServer())
      .post('/users?private-query-value')
      .set('x-business-process-id', 'unsafe id')
      .set('content-type', 'application/json')
      .send('{"private-body-value":')
      .expect(400);

    const id = response.headers['x-business-process-id'];
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(response.body)).not.toContain('private-body-value');
    expect(JSON.stringify(logs.mock.calls)).not.toMatch(
      /private-body-value|private-query-value|unsafe id/,
    );
    expect(logs).toHaveBeenCalledWith(
      `[businessProcessId=${id}] Request failed with status 400`,
      undefined,
    );

    await request(app.getHttpServer())
      .post('/users')
      .set('x-business-process-id', 'parser-id')
      .set('content-type', 'application/json')
      .send('{')
      .expect(400)
      .expect('x-business-process-id', 'parser-id');
    expect(logs.mock.calls[1][0]).toBe(
      '[businessProcessId=parser-id] Request failed with status 400',
    );
  });

  it('only exposes approved client error messages', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const repository = app.get(TricksRepository);
    const findAll = vi.spyOn(repository, 'findAll');
    findAll.mockRejectedValueOnce(
      new BadRequestException('private-database-detail'),
    );
    const response = await request(app.getHttpServer())
      .get('/tricks')
      .expect(400);
    expect(JSON.stringify(response.body)).not.toContain(
      'private-database-detail',
    );

    findAll.mockResolvedValueOnce([]);
    await request(app.getHttpServer())
      .post('/combo-generator')
      .send({ length: 1 })
      .expect(400)
      .expect((result) => {
        expect(result.body.message).toBe('No tricks available for generation');
      });
  });

  it('keeps concurrent error contexts separate without exposing internal errors', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const context = app.get(BusinessProcessContextStore);
    const observedIds: Array<string | undefined> = [];
    vi.spyOn(app.get(TricksRepository), 'findAll').mockImplementation(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        const id = context.getBusinessProcessId();
        observedIds.push(id);
        if (id === 'process-a') {
          throw new Error('private-database-detail');
        }
        throw new HttpException('private-database-detail', 500);
      },
    );

    const responses = await Promise.all(
      ['process-a', 'process-b'].map((id) =>
        request(app.getHttpServer())
          .get('/tricks?private-query-value')
          .set('x-business-process-id', id)
          .expect('x-business-process-id', id)
          .expect(500),
      ),
    );
    expect(observedIds.sort()).toEqual(['process-a', 'process-b']);
    for (const response of responses) {
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
    }
    expect(logs).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logs.mock.calls)).not.toMatch(
      /private-database-detail|private-query-value|Error:|unassigned/,
    );
    for (const id of ['process-a', 'process-b']) {
      expect(logs.mock.calls.some((call) => String(call[0]).includes(id))).toBe(
        true,
      );
    }
  });

  it('/tricks (GET)', async () => {
    const response = await request(app.getHttpServer())
      .get('/tricks')
      .expect(200);

    expect(response.body.length).toBeGreaterThan(0);
  });

  it('keeps database logs isolated between concurrent requests', async () => {
    const logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await Promise.all(
      ['concurrent-a', 'concurrent-b'].map((id) =>
        request(app.getHttpServer())
          .get('/tricks')
          .set('x-business-process-id', id)
          .expect(200),
      ),
    );
    const messages = logs.mock.calls.map((call) => String(call[0]));
    for (const id of ['concurrent-a', 'concurrent-b']) {
      expect(messages).toContain(
        `[businessProcessId=${id}] Database tricks.findAll succeeded`,
      );
    }
    expect(messages.every((message) => !message.includes('unassigned'))).toBe(
      true,
    );
  });

  it('assigns a context to database work outside a request', async () => {
    const logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await app.get(TricksRepository).findById('trick-1');
    const messages = logs.mock.calls.map((call) => String(call[0]));
    expect(messages).toHaveLength(2);
    const id = messages[0].match(
      /\[businessProcessId=(system-[0-9a-f-]+)\]/,
    )?.[1];
    expect(id).toBeDefined();
    expect(messages[1]).toBe(
      `[businessProcessId=${id}] Database tricks.findById succeeded`,
    );
  });

  it('/users/:userId (GET)', () => {
    return request(app.getHttpServer())
      .get('/users/user-1')
      .expect(200)
      .expect((response) => {
        expect(response.body.userId).toBe('user-1');
      });
  });

  it('/users/missing (GET) returns 404', () => {
    return request(app.getHttpServer()).get('/users/missing').expect(404);
  });

  it('supports user CRUD and deletes associated progress', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .send({ user_id: 'crud-user', name: 'Before' })
      .expect(201);
    await request(app.getHttpServer())
      .patch('/users/crud-user')
      .send({ name: 'After' })
      .expect(200)
      .expect({ userId: 'crud-user', name: 'After' });
    await request(app.getHttpServer())
      .post('/users/crud-user/tricks')
      .send({ trick_id: 'trick-1', status: 'learning' })
      .expect(201);
    await request(app.getHttpServer()).delete('/users/crud-user').expect(200);
    await request(app.getHttpServer()).get('/users/crud-user').expect(404);
    await request(app.getHttpServer())
      .get('/users/crud-user/tricks')
      .expect(404);
  });

  it('updates trick catalog fields and rejects invalid or missing tricks', async () => {
    await request(app.getHttpServer())
      .patch('/tricks/trick-1')
      .send({ name: 'Updated Thumb Around', end_slot: 23 })
      .expect(200)
      .expect({
        trickId: 'trick-1',
        name: 'Updated Thumb Around',
        startSlot: 12,
        endSlot: 23,
      });
    await request(app.getHttpServer())
      .patch('/tricks/trick-1')
      .send({ start_slot: 99 })
      .expect(400);
    await request(app.getHttpServer())
      .patch('/tricks/missing-trick')
      .send({ name: 'Missing' })
      .expect(404);
  });

  it('supports nested user-trick CRUD with parent ownership checks', async () => {
    const created = await request(app.getHttpServer())
      .post('/users/user-1/tricks')
      .send({ trick_id: 'trick-1', status: 'learning' })
      .expect(201);
    const userTrickId = created.body.userTrickId as string;
    const list = await request(app.getHttpServer())
      .get('/users/user-1/tricks')
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].trick.trickId).toBe('trick-1');
    await request(app.getHttpServer())
      .get('/users/user-1/tricks/trick-1')
      .expect(200)
      .expect((response) =>
        expect(response.body.userTrickId).toBe(userTrickId),
      );
    await request(app.getHttpServer())
      .get(`/users/user-1/user-tricks/${userTrickId}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/users/user-2/user-tricks/${userTrickId}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/users/user-2/user-tricks/${userTrickId}`)
      .send({ status: 'mastered' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/users/user-2/user-tricks/${userTrickId}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch('/users/user-1/tricks/trick-1')
      .send({ status: 'landed' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/users/user-1/user-tricks/${userTrickId}`)
      .send({ status: 'mastered' })
      .expect(200);
    await request(app.getHttpServer())
      .delete('/users/user-1/tricks/trick-1')
      .expect(200);
    await request(app.getHttpServer())
      .get('/users/user-1/tricks/trick-1')
      .expect(404);
  });

  it('creates progress once and rejects a duplicate user-trick pair', async () => {
    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'user-1', status: 'learning' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .set('x-business-process-id', 'pair-unique')
      .send({ user_id: 'user-1', status: 'mastered' })
      .expect(409)
      .expect('x-business-process-id', 'pair-unique')
      .expect({
        statusCode: 409,
        message: 'Progress for this user and trick already exists',
      });

    const response = await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .expect(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].status).toBe('learning');
  });

  it('enforces user-trick uniqueness for concurrent requests', async () => {
    const responses = await Promise.all(
      ['learning', 'mastered'].map((status) =>
        request(app.getHttpServer())
          .post('/tricks/trick-1/progress')
          .send({ user_id: 'user-1', status }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const progress = await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .expect(200);
    expect(progress.body).toHaveLength(1);
    expect(progress.body[0].status).toBe(
      responses.find((response) => response.status === 201)?.body.status,
    );
  });

  it('maps SQLite unique constraints on users and tricks through the filter', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    vi.spyOn(app.get(UsersRepository), 'exists').mockResolvedValue(false);
    vi.spyOn(app.get(TricksRepository), 'findById').mockResolvedValue(null);

    await request(app.getHttpServer())
      .post('/users')
      .set('x-business-process-id', 'user-unique')
      .send({ user_id: 'user-1', name: 'Existing' })
      .expect(409)
      .expect({ statusCode: 409, message: 'User already exists' });
    await request(app.getHttpServer())
      .post('/tricks')
      .set('x-business-process-id', 'trick-unique')
      .send({
        trick_id: 'trick-1',
        name: 'Existing',
        start_slot: 12,
        end_slot: 12,
      })
      .expect(409)
      .expect({ statusCode: 409, message: 'Trick already exists' });

    expect(logs.mock.calls.map((call) => call[0])).toEqual([
      '[businessProcessId=user-unique] Request failed with status 409',
      '[businessProcessId=trick-unique] Request failed with status 409',
    ]);
  });

  it('maps a SQLite progress primary-key conflict to 409', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    app.get(DatabaseService).connection.exec(`
      CREATE TRIGGER duplicate_progress_id BEFORE INSERT ON user_tricks
      BEGIN
        INSERT INTO user_tricks (user_trick_id, user_id, trick_id, status)
        VALUES (NEW.user_trick_id, 'user-2', 'trick-2', 'none');
      END;
    `);

    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .set('x-business-process-id', 'progress-unique')
      .send({ user_id: 'user-1' })
      .expect(409)
      .expect({
        statusCode: 409,
        message: 'User trick progress already exists',
      });
    expect(logs.mock.calls[0][0]).toBe(
      '[businessProcessId=progress-unique] Request failed with status 409',
    );
    const rows = app
      .get(DatabaseService)
      .connection.prepare('SELECT count(*) AS count FROM user_tricks')
      .get();
    expect(rows?.count).toBe(0);
  });

  it('updates existing progress by user and trick pair', async () => {
    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'user-1' })
      .expect(201);

    await request(app.getHttpServer())
      .patch('/tricks/progress')
      .send({
        user_id: 'user-1',
        trick_id: 'trick-1',
        status: 'mastered',
      })
      .expect(200)
      .expect((response) => {
        expect(response.body.status).toBe('mastered');
      });
  });

  it('returns 404 when updating progress for a missing pair', () => {
    return request(app.getHttpServer())
      .patch('/tricks/progress')
      .send({
        user_id: 'user-1',
        trick_id: 'trick-1',
        status: 'learning',
      })
      .expect(404);
  });

  it('returns 404 when creating progress for a missing user', () => {
    return request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'missing-user' })
      .expect(404);
  });

  it('returns 404 when creating progress for a missing trick', () => {
    return request(app.getHttpServer())
      .post('/tricks/missing-trick/progress')
      .send({ user_id: 'user-1' })
      .expect(404);
  });

  it('/combos (POST)', () => {
    return request(app.getHttpServer())
      .post('/combos')
      .send({
        combo_id: 'combo-test',
        name: 'Test chain',
        trick_ids: ['trick-1', 'trick-2'],
      })
      .expect(201)
      .expect((response) => {
        expect(response.body.combo.comboId).toBe('combo-test');
        expect(response.body.steps).toHaveLength(2);
      });
  });

  it('replays a combo response for an identical idempotency key and body', async () => {
    const logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const first = await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'combo-create-replay')
      .set('x-business-process-id', 'idempotent-process')
      .send({
        combo_id: 'idempotent-combo',
        name: 'Idempotent',
        trick_ids: ['trick-1', 'trick-2'],
      })
      .expect(201);
    const replay = await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'combo-create-replay')
      .set('x-business-process-id', 'idempotent-process')
      .send({
        trick_ids: ['trick-1', 'trick-2'],
        name: 'Idempotent',
        combo_id: 'idempotent-combo',
      })
      .expect(201);

    expect(replay.body).toEqual(first.body);
    const messages = logs.mock.calls.map((call) => String(call[0]));
    expect(messages).toContain(
      '[businessProcessId=idempotent-process] Database combos.idempotency.findByKey succeeded',
    );
    expect(messages).toContain(
      '[businessProcessId=idempotent-process] Database combos.idempotency.insert succeeded',
    );
    expect(
      messages.every((message) =>
        message.includes('businessProcessId=idempotent-process'),
      ),
    ).toBe(true);
    expect(messages.join(' ')).not.toMatch(
      /combo-create-replay|idempotent-combo|Idempotent|SELECT|INSERT/,
    );
    const db = app.get(DatabaseService).connection;
    expect(
      Number(
        db
          .prepare('SELECT count(*) AS count FROM combos WHERE combo_id = ?')
          .get('idempotent-combo')?.count,
      ),
    ).toBe(1);
    expect(
      Number(
        db
          .prepare(
            'SELECT count(*) AS count FROM combo_idempotency WHERE idempotency_key = ?',
          )
          .get('combo-create-replay')?.count,
      ),
    ).toBe(1);
  });

  it('rejects reusing an idempotency key with a different body', async () => {
    await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'combo-create-conflict')
      .send({
        combo_id: 'first-idempotent-combo',
        name: 'First',
        trick_ids: ['trick-1'],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'combo-create-conflict')
      .send({
        combo_id: 'second-idempotent-combo',
        name: 'Second',
        trick_ids: ['trick-2'],
      })
      .expect(409)
      .expect({
        statusCode: 409,
        message: 'Idempotency key already used with a different request',
      });
    const row = app
      .get(DatabaseService)
      .connection.prepare('SELECT count(*) AS count FROM combos')
      .get();
    expect(Number(row?.count)).toBe(2);
  });

  it('serializes concurrent identical requests using one idempotency record', async () => {
    const payload = {
      combo_id: 'concurrent-idempotent-combo',
      name: 'Concurrent',
      trick_ids: ['trick-1', 'trick-2'],
    };
    const responses = await Promise.all(
      [0, 1].map(() =>
        request(app.getHttpServer())
          .post('/combos')
          .set('Idempotency-Key', 'combo-create-concurrent')
          .send(payload),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(responses[0].body).toEqual(responses[1].body);
    const db = app.get(DatabaseService).connection;
    expect(
      Number(
        db
          .prepare('SELECT count(*) AS count FROM combos WHERE combo_id = ?')
          .get(payload.combo_id)?.count,
      ),
    ).toBe(1);
    expect(
      Number(
        db
          .prepare(
            'SELECT count(*) AS count FROM combo_idempotency WHERE idempotency_key = ?',
          )
          .get('combo-create-concurrent')?.count,
      ),
    ).toBe(1);
  });

  it('rolls back combo and idempotency data when step insertion fails', async () => {
    const db = app.get(DatabaseService).connection;
    db.exec(`
      CREATE TRIGGER reject_idempotent_combo_step
      BEFORE INSERT ON combo_tricks
      WHEN NEW.position = 2
      BEGIN SELECT RAISE(ABORT, 'private idempotency trigger'); END;
    `);
    const payload = {
      combo_id: 'idempotency-rollback',
      name: 'Rollback',
      trick_ids: ['trick-1', 'trick-2'],
    };
    await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'combo-create-rollback')
      .send(payload)
      .expect(500)
      .expect({ statusCode: 500, message: 'Internal server error' });
    expect(
      Number(
        db
          .prepare('SELECT count(*) AS count FROM combos WHERE combo_id = ?')
          .get(payload.combo_id)?.count,
      ),
    ).toBe(0);
    expect(
      Number(
        db
          .prepare(
            'SELECT count(*) AS count FROM combo_idempotency WHERE idempotency_key = ?',
          )
          .get('combo-create-rollback')?.count,
      ),
    ).toBe(0);

    db.exec('DROP TRIGGER reject_idempotent_combo_step');
    await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'combo-create-rollback')
      .send(payload)
      .expect(201);
  });

  it('logs a committed combo transaction with the request context', async () => {
    const logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await request(app.getHttpServer())
      .post('/combos')
      .set('x-business-process-id', 'commit-process')
      .send({
        combo_id: 'private-combo',
        name: 'Private name',
        trick_ids: ['trick-1', 'trick-2'],
      })
      .expect(201);
    const messages = logs.mock.calls.map((call) => String(call[0]));
    for (const message of [
      'Database combos.create.begin succeeded',
      'Database combos.insert succeeded',
      'Database comboTricks.insertBatch succeeded',
      'Database combos.create.commit succeeded',
      'CombosService.create succeeded',
    ]) {
      expect(messages).toContain(
        `[businessProcessId=commit-process] ${message}`,
      );
    }
    expect(
      messages.every((message) =>
        message.includes('businessProcessId=commit-process'),
      ),
    ).toBe(true);
    expect(messages.join(' ')).not.toMatch(
      /private-combo|Private name|INSERT|SELECT/,
    );
  });

  it('allows repeated tricks at distinct positions and loads them in one batch', async () => {
    await request(app.getHttpServer())
      .post('/combos')
      .send({
        combo_id: 'repeated',
        name: 'Repeated',
        steps: [
          { trick_id: 'trick-1', position: 3 },
          { trick_id: 'trick-2', position: 2 },
          { trick_id: 'trick-1', position: 1 },
        ],
      })
      .expect(201);

    const service = app.get(TricksService);
    const batch = vi.spyOn(service, 'findByIds');
    const single = vi.spyOn(service, 'findById');
    const queries = vi.spyOn(app.get(DatabaseService).connection, 'prepare');
    const logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const response = await request(app.getHttpServer())
      .get('/combos/repeated')
      .set('x-business-process-id', 'combo-batch')
      .expect(200);
    expect(batch).toHaveBeenCalledOnce();
    expect(batch).toHaveBeenCalledWith(['trick-1', 'trick-2']);
    expect(single).not.toHaveBeenCalled();
    expect(
      queries.mock.calls.filter(([sql]) => sql.includes('FROM tricks')),
    ).toHaveLength(1);
    expect(logs.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=combo-batch] Database tricks.findByIds succeeded',
    );
    expect(logs.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=combo-batch] CombosService.findById succeeded',
    );
    expect(
      response.body.steps.map((step: { position: number }) => step.position),
    ).toEqual([1, 2, 3]);
    expect(
      response.body.steps.map((step: { trickId: string }) => step.trickId),
    ).toEqual(['trick-1', 'trick-2', 'trick-1']);
  });

  it('rejects duplicate positions without saving a combo', async () => {
    await request(app.getHttpServer())
      .post('/combos')
      .send({
        combo_id: 'duplicate-position',
        name: 'Invalid',
        steps: [
          { trick_id: 'trick-1', position: 1 },
          { trick_id: 'trick-2', position: 1 },
        ],
      })
      .expect(409);
    await request(app.getHttpServer())
      .get('/combos/duplicate-position')
      .expect(404);
  });

  it('protects stored combos from duplicate IDs and positions', async () => {
    const repository = app.get(CombosRepository);
    const original = await repository.findById('combo-1');
    await expect(
      repository.create({ comboId: 'combo-1', name: 'Overwrite' }, []),
    ).rejects.toBeInstanceOf(StorageConflictError);
    expect(await repository.findById('combo-1')).toEqual(original);

    await expect(
      repository.create({ comboId: 'duplicate', name: 'Invalid' }, [
        { trickId: 'trick-1', position: 1 },
        { trickId: 'trick-2', position: 1 },
      ]),
    ).rejects.toBeInstanceOf(StorageConflictError);
    expect(await repository.findById('duplicate')).toBeNull();
  });

  it('maps a SQLite step-position conflict to 409 and rolls back', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const repository = app.get(CombosRepository);
    const create = repository.create.bind(repository);
    vi.spyOn(repository, 'create').mockImplementation((combo, steps) =>
      create(combo, [steps[0], { ...steps[1], position: steps[0].position }]),
    );

    await request(app.getHttpServer())
      .post('/combos')
      .set('x-business-process-id', 'position-unique')
      .send({
        combo_id: 'conflicting-steps',
        name: 'Conflict',
        trick_ids: ['trick-1', 'trick-2'],
      })
      .expect(409)
      .expect({ statusCode: 409, message: 'Duplicate combo step position' });
    expect(logs.mock.calls[0][0]).toBe(
      '[businessProcessId=position-unique] Request failed with status 409',
    );
    expect(await repository.findById('conflicting-steps')).toBeNull();
  });

  it('rolls back a combo if a later step violates a foreign key', async () => {
    const repository = app.get(CombosRepository);
    await expect(
      repository.create({ comboId: 'rollback', name: 'Invalid' }, [
        { trickId: 'trick-1', position: 1 },
        { trickId: 'missing', position: 2 },
      ]),
    ).rejects.toThrow();
    expect(await repository.findById('rollback')).toBeNull();
    const row = app
      .get(DatabaseService)
      .connection.prepare(
        'SELECT count(*) AS count FROM combo_tricks WHERE combo_id = ?',
      )
      .get('rollback');
    expect(row?.count).toBe(0);
  });

  it('rejects deletion of a referenced trick and preserves its progress', async () => {
    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'user-1' })
      .expect(201);
    await request(app.getHttpServer()).delete('/tricks/trick-1').expect(409);
    await request(app.getHttpServer()).get('/tricks/trick-1').expect(200);
    const progress = await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .expect(200);
    expect(progress.body).toHaveLength(1);
  });

  it('deletes progress when an unreferenced trick is deleted', async () => {
    await request(app.getHttpServer())
      .post('/tricks/trick-4/progress')
      .send({ user_id: 'user-1' })
      .expect(201);
    await request(app.getHttpServer()).delete('/tricks/trick-4').expect(200);
    const progress = await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .expect(200);
    expect(progress.body).toEqual([]);
  });

  it('persists records across restarts without restoring deleted seed data', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .send({ user_id: 'persistent-user', name: 'Persistent' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'persistent-user', status: 'landed' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/combo-generator')
      .send({ length: 2, save: true, combo_id: 'persistent-combo' })
      .expect(201);
    await request(app.getHttpServer()).delete('/tricks/trick-4').expect(200);
    await app.close();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    await request(app.getHttpServer())
      .get('/users/persistent-user')
      .expect(200);
    const progress = await request(app.getHttpServer())
      .get('/tricks/users/persistent-user/progress')
      .expect(200);
    expect(progress.body[0].status).toBe('landed');
    const combo = await request(app.getHttpServer())
      .get('/combos/persistent-combo')
      .expect(200);
    expect(combo.body.steps).toHaveLength(2);
    await request(app.getHttpServer()).get('/tricks/trick-4').expect(404);
  });

  it('persists idempotency responses across application restarts', async () => {
    const body = {
      combo_id: 'persistent-idempotent-combo',
      name: 'Persistent idempotency',
      trick_ids: ['trick-1', 'trick-2'],
    };
    const first = await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'persistent-combo-key')
      .send(body)
      .expect(201);
    await app.close();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    const replay = await request(app.getHttpServer())
      .post('/combos')
      .set('Idempotency-Key', 'persistent-combo-key')
      .send(body)
      .expect(201);
    expect(replay.body).toEqual(first.body);
    const rows = app
      .get(DatabaseService)
      .connection.prepare(
        'SELECT count(*) AS count FROM combos WHERE combo_id = ?',
      )
      .get(body.combo_id);
    expect(Number(rows?.count)).toBe(1);
  });

  it('migrates schema version 1 without reseeding existing rows', async () => {
    const db = app.get(DatabaseService).connection;
    db.exec('DROP TABLE combo_idempotency; PRAGMA user_version = 1');
    await app.close();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    const migratedDb = app.get(DatabaseService).connection;
    expect(migratedDb.prepare('PRAGMA user_version').get()?.user_version).toBe(
      2,
    );
    expect(
      migratedDb
        .prepare('SELECT count(*) AS count FROM users WHERE user_id = ?')
        .get('user-1')?.count,
    ).toBe(1);
    expect(
      migratedDb
        .prepare(
          'SELECT count(*) AS count FROM combo_idempotency WHERE idempotency_key = ?',
        )
        .get('legacy-key')?.count,
    ).toBe(0);
  });

  it('fails startup when the SQLite path is invalid', async () => {
    process.env.SQLITE_PATH = join(databaseDirectory, 'missing', 'db.sqlite');
    try {
      await expect(
        Test.createTestingModule({ imports: [AppModule] }).compile(),
      ).rejects.toThrow();
    } finally {
      process.env.SQLITE_PATH = databasePath;
    }
  });

  it('maps an actual SQLite failure to a sanitized 500 with the request ID', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    app.get(DatabaseService).connection.exec(`
      CREATE TRIGGER reject_user BEFORE INSERT ON users
      BEGIN SELECT RAISE(ABORT, 'private sqlite failure'); END;
    `);
    const response = await request(app.getHttpServer())
      .post('/users')
      .set('x-business-process-id', 'sqlite-failure')
      .send({ user_id: 'new-user', name: 'New' })
      .expect(500)
      .expect('x-business-process-id', 'sqlite-failure');
    expect(response.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(JSON.stringify(logs.mock.calls)).not.toContain('private sqlite');
    expect(logs.mock.calls[0][0]).toBe(
      '[businessProcessId=sqlite-failure] Request failed with status 500',
    );
  });

  it('reports a rollback failure without exposing database errors', async () => {
    const warnings = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const errors = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const db = app.get(DatabaseService).connection;
    db.exec(`
      CREATE TRIGGER reject_combo_step BEFORE INSERT ON combo_tricks
      BEGIN SELECT RAISE(ABORT, 'private insert failure'); END;
    `);
    const exec = db.exec.bind(db);
    vi.spyOn(db, 'exec').mockImplementation((sql) => {
      if (sql === 'ROLLBACK') {
        exec(sql);
        throw new Error('private rollback failure');
      }
      return exec(sql);
    });

    await request(app.getHttpServer())
      .post('/combos')
      .set('x-business-process-id', 'rollback-error')
      .send({ combo_id: 'rollback-test', name: 'Test', trick_ids: ['trick-1'] })
      .expect(500)
      .expect({ statusCode: 500, message: 'Internal server error' });
    expect(warnings.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=rollback-error] Database combos.create.rollback failed',
    );
    expect(errors.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=rollback-error] Request failed with status 500',
    );
    expect(
      JSON.stringify([...warnings.mock.calls, ...errors.mock.calls]),
    ).not.toMatch(/private insert failure|private rollback failure/);
    expect(
      db
        .prepare('SELECT count(*) AS count FROM combos WHERE combo_id = ?')
        .get('rollback-test')?.count,
    ).toBe(0);
  });

  it('sanitizes SQLite read and transaction failures through the filter', async () => {
    const logs = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const operationLogs = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const warnings = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const db = app.get(DatabaseService).connection;
    db.exec(`
      CREATE TRIGGER reject_combo_step BEFORE INSERT ON combo_tricks
      WHEN NEW.position = 2
      BEGIN SELECT RAISE(ABORT, 'private transaction failure'); END;
    `);
    await request(app.getHttpServer())
      .post('/combos')
      .set('x-business-process-id', 'transaction-error')
      .send({
        combo_id: 'failed-combo',
        name: 'Failed',
        trick_ids: ['trick-1', 'trick-2'],
      })
      .expect(500)
      .expect({ statusCode: 500, message: 'Internal server error' });
    expect(
      db
        .prepare('SELECT count(*) AS count FROM combos WHERE combo_id = ?')
        .get('failed-combo')?.count,
    ).toBe(0);
    expect(
      db
        .prepare(
          'SELECT count(*) AS count FROM combo_tricks WHERE combo_id = ?',
        )
        .get('failed-combo')?.count,
    ).toBe(0);
    expect(operationLogs.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=transaction-error] Database combos.create.rollback succeeded',
    );
    expect(warnings.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=transaction-error] Database comboTricks.insertBatch failed',
    );
    expect(warnings.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=transaction-error] CombosService.create failed',
    );

    db.exec('ALTER TABLE tricks RENAME TO private_table_name');
    await request(app.getHttpServer())
      .get('/tricks')
      .set('x-business-process-id', 'read-error')
      .expect(500)
      .expect({ statusCode: 500, message: 'Internal server error' });
    expect(logs.mock.calls.map((call) => call[0])).toEqual([
      '[businessProcessId=transaction-error] Request failed with status 500',
      '[businessProcessId=read-error] Request failed with status 500',
    ]);
    expect(JSON.stringify(logs.mock.calls)).not.toMatch(
      /private transaction failure|private_table_name|SELECT|INSERT/,
    );
    expect(
      JSON.stringify([...warnings.mock.calls, ...operationLogs.mock.calls]),
    ).not.toMatch(
      /private transaction failure|private_table_name|SELECT|INSERT/,
    );
  });

  it('returns 404 for missing tricks referenced by combos or progress', async () => {
    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'user-1' })
      .expect(201);
    vi.spyOn(app.get(TricksRepository), 'findByIds').mockResolvedValue([]);
    await request(app.getHttpServer()).get('/combos/combo-1').expect(404);
    await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .expect(404);
  });

  it('loads progress tricks in one batch', async () => {
    for (const id of ['trick-1', 'trick-2']) {
      await request(app.getHttpServer())
        .post(`/tricks/${id}/progress`)
        .send({ user_id: 'user-1', status: 'learning' })
        .expect(201);
    }
    const repository = app.get(TricksRepository);
    const batch = vi.spyOn(repository, 'findByIds');
    const single = vi.spyOn(repository, 'findById');
    const queries = vi.spyOn(app.get(DatabaseService).connection, 'prepare');
    const logs = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const response = await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .set('x-business-process-id', 'progress-batch')
      .expect(200);
    expect(batch).toHaveBeenCalledOnce();
    expect(batch).toHaveBeenCalledWith(['trick-1', 'trick-2']);
    expect(single).not.toHaveBeenCalled();
    expect(
      queries.mock.calls.filter(([sql]) => sql.includes('FROM tricks')),
    ).toHaveLength(1);
    expect(logs.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=progress-batch] Database tricks.findByIds succeeded',
    );
    expect(logs.mock.calls.map((call) => call[0])).toContain(
      '[businessProcessId=progress-batch] TricksService.getProgress succeeded',
    );
    expect(
      response.body.map(
        (item: { trick: { trickId: string } }) => item.trick.trickId,
      ),
    ).toEqual(['trick-1', 'trick-2']);
  });

  it('/combo-generator (POST)', () => {
    return request(app.getHttpServer())
      .post('/combo-generator')
      .send({ length: 3 })
      .expect(201)
      .expect((response) => {
        expect(response.body).toHaveLength(3);
      });
  });

  it('/combo-generator (POST) saves a full-catalog chain with generated ID', () => {
    return request(app.getHttpServer())
      .post('/combo-generator')
      .send({
        length: 5,
        save: true,
        user_id: 'missing-user',
        statuses: ['invalid-status'],
      })
      .expect(201)
      .expect((response) => {
        expect(response.body.combo.comboId).toMatch(/^combo-[0-9a-f-]{36}$/);
        expect(response.body.steps).toHaveLength(5);
        expect(
          response.body.steps.map(
            (step: { position: number }) => step.position,
          ),
        ).toEqual([1, 2, 3, 4, 5]);
      });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    if (previousDatabasePath === undefined) {
      delete process.env.SQLITE_PATH;
    } else {
      process.env.SQLITE_PATH = previousDatabasePath;
    }
    rmSync(databasePath, { force: true });
    rmdirSync(databaseDirectory);
  });
});
