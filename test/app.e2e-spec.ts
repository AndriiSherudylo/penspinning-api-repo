import {
  BadRequestException,
  ConflictException,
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
import { TricksRepository } from '../src/tricks/repositories/tricks.repository.js';
import { TricksService } from '../src/tricks/services/tricks.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/version (GET)', () => {
    return request(app.getHttpServer())
      .get('/version')
      .expect(200)
      .expect('x-business-process-id', /^[0-9a-f-]{36}$/)
      .expect(/[0-9a-f]{7,}/);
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

  it('creates progress once and rejects a duplicate user-trick pair', async () => {
    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'user-1', status: 'learning' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/tricks/trick-1/progress')
      .send({ user_id: 'user-1', status: 'mastered' })
      .expect(409);

    const response = await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .expect(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].status).toBe('learning');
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
    const response = await request(app.getHttpServer())
      .get('/combos/repeated')
      .expect(200);
    expect(batch).toHaveBeenCalledOnce();
    expect(batch).toHaveBeenCalledWith(['trick-1', 'trick-2']);
    expect(single).not.toHaveBeenCalled();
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
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await repository.findById('combo-1')).toEqual(original);

    await expect(
      repository.create({ comboId: 'duplicate', name: 'Invalid' }, [
        { trickId: 'trick-1', position: 1 },
        { trickId: 'trick-2', position: 1 },
      ]),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await repository.findById('duplicate')).toBeNull();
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
    const response = await request(app.getHttpServer())
      .get('/tricks/users/user-1/progress')
      .expect(200);
    expect(batch).toHaveBeenCalledOnce();
    expect(batch).toHaveBeenCalledWith(['trick-1', 'trick-2']);
    expect(single).not.toHaveBeenCalled();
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
  });
});
