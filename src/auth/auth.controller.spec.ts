import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AuthGuard } from '../shared/auth.guard';
import { Account } from './account.entity';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

const DAY = 24 * 60 * 60 * 1000;

describe('AuthController', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [Account],
      // The MySQL date functions the query relies on, with dates kept as milliseconds.
      prepareDatabase: (db) => {
        db.function('NOW', () => Date.now());
        db.function('DATEDIFF', (a, b) => Math.floor((a - b) / DAY));
      },
    }).initialize();
    await dataSource.query('CREATE TABLE account (id, last_ip, last_login)');
    for (const [id, ip, daysAgo] of [
      [1, '10.0.0.1', 0],
      [2, '10.0.0.1', 2],
      [3, '10.0.0.2', 5],
      [4, '10.0.0.3', 40],
    ]) {
      await dataSource.query('INSERT INTO account VALUES (?, ?, ?)', [
        id,
        ip,
        Date.now() - Number(daysAgo) * DAY,
      ]);
    }

    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: {} },
        { provide: getDataSourceToken('authConnection'), useValue: dataSource },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => false })
      .compile();

    app = module.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await dataSource.destroy();
  });

  it.each([
    [0, 0, 0],
    [7, 3, 2],
    [60, 4, 3],
  ])('pulse/%i counts the recent logins', async (days, accounts, IPs) => {
    await request(app.getHttpServer())
      .get(`/auth/pulse/${days}`)
      .expect(200, [{ accounts, IPs }]);
  });

  it.each(['abc', '1.5', '7abc'])('pulse/%s answers 400', async (days) => {
    await request(app.getHttpServer()).get(`/auth/pulse/${days}`).expect(400);
  });
});
