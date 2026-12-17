import { ConflictException, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { CombosRepository } from '../src/combos/repositories/combos.repository.js';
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
    await app.close();
  });
});
