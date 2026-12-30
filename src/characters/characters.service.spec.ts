import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { Soap } from '../shared/soap';
import { DbcService } from '../storage/dbc.service';
import { CharacterAchievement } from './character_achievement.entity';
import { CharacterAchievementProgress } from './character_achievement_progress.entity';
import { CharacterBanned } from './character_banned.entity';
import { Characters } from './characters.entity';
import { CharactersService } from './characters.service';
import { LogArenaFights } from './log_arena_fights.entity';
import { LogArenaMemberstats } from './log_arena_memberstats.entity';
import { RecoveryItem } from './recovery_item.entity';
import { Worldstates } from './worldstates.entity';

const CONNECTION = 'charactersConnection';

const CHARACTERS = [
  { guid: 7, name: 'First', account: 2 },
  { guid: 9, name: 'Second', account: 2 },
  { guid: 3, name: 'Other', account: 1 },
];

const RECOVERY_ITEMS = [
  { Id: 55, Guid: 3, ItemEntry: 2589, Count: 20 },
  { Id: 56, Guid: 7, ItemEntry: 2589, Count: 5 },
  { Id: 57, Guid: 9, ItemEntry: 4306, Count: 1 },
];

const JOINED_ROW = {
  guid: 7,
  name: 'First',
  account: 2,
  ip: '127.0.0.1',
  race: 1,
  class: 8,
  gender: 1,
  level: 80,
  achievement: 6,
  fight_id: 4,
  member_id: 1,
  team: 12,
  damage: 100,
  heal: 50,
  kblows: 3,
};

const matches = (
  row: Record<string, unknown>,
  where: Record<string, unknown>,
): boolean => Object.entries(where).every(([key, value]) => row[key] === value);

// Like TypeORM, hand back only the selected columns.
const only = (
  row: Record<string, unknown>,
  select: string[] = Object.keys(row),
): Record<string, unknown> =>
  Object.fromEntries(select.map((key) => [key, row[key]]));

// A query builder over a single joined row, which hands back only the selected aliases.
const queryBuilderOf = (row: Record<string, unknown>) => {
  let aliases: string[] = [];
  const selected = () => only(row, aliases);
  const builder = {
    select: jest.fn((columns: string | string[]) => {
      aliases = [columns].flat().map((column) => column.split(/ as /i).pop());
      return builder;
    }),
    leftJoin: jest.fn(() => builder),
    where: jest.fn(() => builder),
    orderBy: jest.fn(() => builder),
    limit: jest.fn(() => builder),
    getRawMany: jest.fn(async () => [selected()]),
    getRawOne: jest.fn(async () => selected()),
  };
  return builder;
};

describe('CharactersService', () => {
  let service: CharactersService;
  let recoveryItems: typeof RECOVERY_ITEMS;
  let recoveryItemRepository: {
    find: jest.Mock;
    findOne: jest.Mock;
    delete: jest.Mock;
  };
  let soap: jest.SpyInstance;
  let charactersDataSource: { query: jest.Mock };

  beforeEach(async () => {
    recoveryItems = RECOVERY_ITEMS.map((row) => ({ ...row }));
    recoveryItemRepository = {
      find: jest.fn(async ({ where }) =>
        recoveryItems.filter((row) => matches(row, where)),
      ),
      findOne: jest.fn(async ({ select, where }) => {
        const row = recoveryItems.find((item) => matches(item, where));
        return row ? only(row, select) : null;
      }),
      delete: jest.fn(async (where) => {
        const remaining = recoveryItems.filter((row) => !matches(row, where));
        const affected = recoveryItems.length - remaining.length;
        recoveryItems.splice(0, recoveryItems.length, ...remaining);
        return { affected };
      }),
    };
    charactersDataSource = { query: jest.fn() };
    const charactersRepository = {
      findOne: jest.fn(async ({ select, where }) => {
        const row = CHARACTERS.find((item) => matches(item, where));
        return row ? only(row, select) : null;
      }),
    };

    const module = await Test.createTestingModule({
      providers: [
        CharactersService,
        {
          provide: getRepositoryToken(Characters, CONNECTION),
          useValue: charactersRepository,
        },
        {
          provide: getRepositoryToken(RecoveryItem, CONNECTION),
          useValue: recoveryItemRepository,
        },
        ...[CharacterBanned, Worldstates, CharacterAchievementProgress].map(
          (entity) => ({
            provide: getRepositoryToken(entity, CONNECTION),
            useValue: {},
          }),
        ),
        ...[LogArenaFights, LogArenaMemberstats, CharacterAchievement].map(
          (entity) => ({
            provide: getRepositoryToken(entity, CONNECTION),
            useValue: { createQueryBuilder: () => queryBuilderOf(JOINED_ROW) },
          }),
        ),
        { provide: getDataSourceToken('authConnection'), useValue: {} },
        {
          provide: getDataSourceToken(CONNECTION),
          useValue: charactersDataSource,
        },
        {
          provide: DbcService,
          useValue: { getAchievementPoints: () => new Map([[6, 10]]) },
        },
      ],
    }).compile();

    service = module.get(CharactersService);
    soap = jest.spyOn(Soap, 'command').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('recoveryItemList', () => {
    it('lists the rows of any character of the account', async () => {
      await expect(service.recoveryItemList(9, 2)).resolves.toEqual([
        { Id: 57, Guid: 9, ItemEntry: 4306, Count: 1 },
      ]);
      expect(recoveryItemRepository.find).toHaveBeenCalledWith({
        where: { Guid: 9 },
      });
    });

    it('rejects a character that does not belong to the account', async () => {
      await expect(service.recoveryItemList(3, 2)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(recoveryItemRepository.find).not.toHaveBeenCalled();
    });
  });

  describe('recoveryItem', () => {
    it('mails the stored item of a row owned by the requested character', async () => {
      await expect(
        service.recoveryItem({ id: 56, guid: 7 }, 2),
      ).resolves.toEqual({ status: 'success' });
      expect(recoveryItemRepository.delete).toHaveBeenCalledWith({
        Id: 56,
        Guid: 7,
      });
      expect(soap).toHaveBeenCalledWith(
        'send items First "Recovery Item" "AzerothJS Recovery Item" 2589:5',
      );
      expect(recoveryItems.map((row) => row.Id)).toEqual([55, 57]);
    });

    it('accepts any character of the account, not only the first one', async () => {
      await expect(
        service.recoveryItem({ id: 57, guid: 9 }, 2),
      ).resolves.toEqual({ status: 'success' });
      expect(soap).toHaveBeenCalledWith(
        'send items Second "Recovery Item" "AzerothJS Recovery Item" 4306:1',
      );
    });

    it('rejects a row owned by another character', async () => {
      await expect(
        service.recoveryItem({ id: 55, guid: 7 }, 2),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(recoveryItemRepository.delete).not.toHaveBeenCalled();
      expect(soap).not.toHaveBeenCalled();
      expect(recoveryItems).toHaveLength(3);
    });

    it('rejects a character that does not belong to the account', async () => {
      await expect(
        service.recoveryItem({ id: 55, guid: 3 }, 2),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(recoveryItemRepository.delete).not.toHaveBeenCalled();
      expect(soap).not.toHaveBeenCalled();
    });

    it('mails a row only once when it is requested concurrently', async () => {
      const results = await Promise.allSettled([
        service.recoveryItem({ id: 56, guid: 7 }, 2),
        service.recoveryItem({ id: 56, guid: 7 }, 2),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(soap).toHaveBeenCalledTimes(1);
    });
  });

  describe('public answers do not expose the account of a character', () => {
    it('achievement ranking', async () => {
      await service.refreshAchievementsSummary();

      expect(service.getCharacterAchievements(1, 25).data).toEqual([
        {
          guid: 7,
          achievement_points: 10,
          name: 'First',
          level: 80,
          race: 1,
          class: 8,
          gender: 1,
        },
      ]);
    });

    it('arena fight stats', async () => {
      const { memberStats } = await service.getLogArenaFightStats(4);

      expect(memberStats).toEqual([
        {
          fight_id: 4,
          member_id: 1,
          name: 'First',
          guid: 7,
          team: 12,
          damage: 100,
          heal: 50,
          kblows: 3,
          race: 1,
          gender: 1,
          class: 8,
          level: 80,
        },
      ]);
    });

    it('challenge modes leaderboard', async () => {
      charactersDataSource.query.mockImplementation(async (sql: string) =>
        sql.includes('COUNT(*)') ? [{ total: '0' }] : [],
      );

      await service.getChallengeModesLeaderboard({ challenge: 1 });

      expect(charactersDataSource.query).toHaveBeenCalledTimes(2);
      for (const [sql] of charactersDataSource.query.mock.calls) {
        expect(sql).not.toMatch(/\baccount\b/i);
      }
    });
  });
});
