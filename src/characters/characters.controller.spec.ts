import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AuthGuard } from '../shared/auth.guard';
import { ArenaTeam } from './arena_team.entity';
import { ArenaTeamMember } from './arena_team_member.entity';
import { BattlegroundDeserters } from './battleground_deserters.entity';
import { CharacterArenaStats } from './character_arena_stats.entity';
import { CharactersController } from './characters.controller';
import { Characters } from './characters.entity';
import { CharactersService } from './characters.service';

const SCHEMA = [
  'CREATE TABLE characters (guid, account, name, race, class, gender, level)',
  'CREATE TABLE battleground_deserters (guid, type, datetime)',
  'CREATE TABLE arena_team (arenaTeamId, name, captainGuid, type, rating)',
  'CREATE TABLE arena_team_member (arenaTeamId, guid, personalRating)',
  'CREATE TABLE character_arena_stats (guid, slot, matchMakerRating, maxMMR)',
  `INSERT INTO characters VALUES
    (7, 2, 'First', 1, 8, 1, 80), (9, 2, 'Second', 2, 1, 0, 80), (3, 1, 'Fi''ora', 4, 4, 1, 70)`,
  `INSERT INTO battleground_deserters VALUES
    (7, 1, '2026-01-01'), (9, 1, '2026-01-03'), (3, 1, '2026-01-02')`,
  `INSERT INTO arena_team VALUES
    (1, 'Low', 7, 2, 1500), (2, 'High', 9, 2, 1900), (3, 'Trio', 3, 3, 1700)`,
  'INSERT INTO arena_team_member VALUES (1, 7, 1510), (2, 9, 1910), (2, 3, 1890)',
  'INSERT INTO character_arena_stats VALUES (9, 0, 1950, 2000)',
];

describe('CharactersController', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [
        ArenaTeam,
        ArenaTeamMember,
        BattlegroundDeserters,
        CharacterArenaStats,
        Characters,
      ],
    }).initialize();
    for (const statement of SCHEMA) {
      await dataSource.query(statement);
    }

    const module = await Test.createTestingModule({
      controllers: [CharactersController],
      providers: [
        { provide: CharactersService, useValue: {} },
        {
          provide: getDataSourceToken('charactersConnection'),
          useValue: dataSource,
        },
        { provide: getDataSourceToken('authConnection'), useValue: {} },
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

  const get = (path: string) =>
    request(app.getHttpServer()).get(`/characters/${path}`);

  describe('battleground_deserters', () => {
    const names = async (path: string) => {
      const { body } = await get(`battleground_deserters/${path}`).expect(200);
      return body.map(({ name }) => name);
    };

    it('returns the latest deserters first', async () => {
      expect(await names('10')).toEqual(['Second', "Fi'ora", 'First']);
    });

    it('applies count and from', async () => {
      expect(await names('1?from=1')).toEqual(["Fi'ora"]);
      expect(await names('2?from=')).toEqual(['Second', "Fi'ora"]);
    });

    it.each([
      ['part of the name in any case', 'IRS', ['First']],
      ['an empty name', '', ['Second', "Fi'ora", 'First']],
      ['the _ wildcard', 'f_r', ['First']],
      ['an apostrophe', "i'o", ["Fi'ora"]],
      ['a name nobody has', "x' y", []],
    ])('filters by %s', async (_, name, expected) => {
      expect(await names(`10?from=0&name=${encodeURIComponent(name)}`)).toEqual(
        expected,
      );
    });

    it.each([
      'abc',
      '-1',
      '1.5',
      '1e30',
      '10?from=abc',
      '10?from=-1',
      '10?from=1e30',
      '10?name=a&name=b',
    ])('answers 400 to %s', async (path) => {
      await get(`battleground_deserters/${path}`).expect(400);
    });
  });

  describe('arena teams', () => {
    it('returns a team by id', async () => {
      const { body } = await get('arena_team/id/1').expect(200);

      expect(body).toEqual([
        {
          arenaTeamId: 1,
          name: 'Low',
          captainGuid: 7,
          type: 2,
          rating: 1500,
          captainName: 'First',
          captainRace: 1,
          captainGender: 1,
          captainClass: 8,
        },
      ]);
    });

    it('returns the teams of a type by rating', async () => {
      const { body } = await get('arena_team/type/2').expect(200);

      expect(body.map(({ name }) => name)).toEqual(['High', 'Low']);
    });

    it('returns the members of a team', async () => {
      const { body } = await get('arena_team_member/2').expect(200);

      expect(
        body.map(({ name, matchmakerRating }) => [name, matchmakerRating]),
      ).toEqual([
        ['Second', 1950],
        ["Fi'ora", null],
      ]);
    });

    it.each(['arena_team/id', 'arena_team/type', 'arena_team_member'])(
      '%s answers an empty list for an unknown number',
      async (path) => {
        await get(`${path}/99`).expect(200, []);
      },
    );

    it.each(['arena_team/id', 'arena_team/type', 'arena_team_member'])(
      '%s answers 400 to a value that is not an integer',
      async (path) => {
        await get(`${path}/abc`).expect(400);
        await get(`${path}/1.5`).expect(400);
        await get(`${path}/1abc`).expect(400);
      },
    );
  });
});
