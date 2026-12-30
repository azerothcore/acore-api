import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';

import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Account } from '../auth/account.decorator';
import { AccountAccess } from '../auth/account_access.entity';
import { AuthGuard } from '../shared/auth.guard';
import { ArenaTeam } from './arena_team.entity';
import { ArenaTeamMember } from './arena_team_member.entity';
import { BattlegroundDeserters } from './battleground_deserters.entity';
import { CharacterArenaStats } from './character_arena_stats.entity';
import { Characters } from './characters.entity';
import { CharactersService } from './characters.service';
import {
  BattlegroundDesertersParamsDto,
  BattlegroundDesertersQueryDto,
} from './dto/battleground_deserters.dto';
import { ChallengeModesLeaderboardQueryDto } from './dto/challenge_modes.dto';
import {
  ChallengeModeCharacter,
  ChallengeModeStats,
} from './dto/challenge_modes.interface';
import { CharactersDto } from './dto/characters.dto';
import { Paginated } from './dto/characters.interface';
import { LogArenaFightResponse } from './dto/log_arena_fight.interface';
import { LogArenaFightsStatsResponse } from './dto/log_arena_fight_stats.interface';
import { LogArenaFightsQueryDto } from './dto/log_arena_fights.dto';
import { RecoveryItemDTO } from './dto/recovery_item.dto';
import { Guild } from './guild.entity';
import { GuildMember } from './guild_member.entity';
import { RecoveryItem } from './recovery_item.entity';
import { Worldstates } from './worldstates.entity';

@Controller('characters')
export class CharactersController {
  constructor(
    private readonly charactersService: CharactersService,
    @InjectDataSource('charactersConnection')
    private readonly charactersDataSource: DataSource,
    @InjectDataSource('authConnection')
    private readonly authDataSource: DataSource,
  ) {}

  @Get('/online')
  async online() {
    const accountGMs = await this.authDataSource
      .getRepository(AccountAccess)
      .createQueryBuilder('account_access')
      .select(['id'])
      .where('gmlevel > 0')
      .getRawMany();

    const GmIds = accountGMs.map((aa) => aa.id);

    const characters = await this.charactersDataSource
      .getRepository(Characters)
      .createQueryBuilder('characters')
      .leftJoinAndSelect(GuildMember, 'gm', 'gm.guid = characters.guid')
      .leftJoinAndSelect(Guild, 'g', 'g.guildid = gm.guildid')
      .where('online = 1 AND account NOT IN (' + GmIds.join(',') + ')')
      .select([
        'characters.guid as guid',
        'characters.name as name',
        'characters.race as race',
        'characters.class as class',
        'characters.gender as gender',
        'characters.level as level',
        'characters.map as map',
        'characters.instance_id as instance_id',
        'characters.zone as zone',
        'gm.guildid as guildId',
        'g.name as guildName',
      ])
      .getRawMany();

    return characters;
  }

  /* characters statistics */
  @Get('/stats')
  async characters_stats() {
    return await this.charactersDataSource
      .getRepository(Characters)
      .createQueryBuilder('characters')
      .select([
        'characters.race as race',
        'characters.class as class',
        'characters.level as level',
      ])
      .getRawMany();
  }

  /* characters data */
  @Get('/search_characters')
  async character_data(@Query('name') name: string) {
    const repo = this.charactersDataSource.getRepository(Characters);

    // If 'name' parameter is null  or void, return all characters
    if (!name || name.trim() === '') {
      return await repo
        .createQueryBuilder('characters')
        .select([
          'characters.guid as guid',
          'characters.name as name',
          'characters.race as race',
          'characters.class as class',
          'characters.level as level',
          'characters.gender as gender',
        ])
        .getRawMany();
    }

    // if 'name" is there, search with filter
    return await repo
      .createQueryBuilder('characters')
      .select([
        'characters.guid as guid',
        'characters.name as name',
        'characters.race as race',
        'characters.class as class',
        'characters.level as level',
        'characters.gender as gender',
      ])
      .where('LOWER(characters.name) LIKE :name', {
        name: `${name.toLowerCase()}%`,
      })
      .getRawMany();
  }

  /* battleground_deserters */
  @Get('/battleground_deserters/:count')
  async battleground_deserters(
    @Param(new ValidationPipe({ transform: true }))
    { count }: BattlegroundDesertersParamsDto,
    @Query(new ValidationPipe({ transform: true, whitelist: true }))
    { from, name }: BattlegroundDesertersQueryDto,
  ) {
    const queryBuilder = this.charactersDataSource
      .getRepository(BattlegroundDeserters)
      .createQueryBuilder('battleground_deserters')
      .innerJoinAndSelect(
        Characters,
        'c',
        'c.guid = battleground_deserters.guid',
      )
      .select([
        'battleground_deserters.*',
        'c.account as account',
        'c.guid AS guid',
        'c.name AS name',
        'c.level AS level',
        'c.race AS race',
        'c.class AS class',
        'c.gender AS gender',
      ])
      .orderBy({ 'battleground_deserters.datetime': 'DESC' })
      .offset(from)
      .limit(count);

    if (name) {
      queryBuilder.where('UPPER(name) LIKE UPPER(:name)', {
        name: `%${name}%`,
      });
    }

    return await queryBuilder.getRawMany();
  }

  /* Arena routes */

  @Get('/arena_team/id/:arenaTeamId')
  async arena_team_id(@Param('arenaTeamId', ParseIntPipe) arenaTeamId: number) {
    return await this.charactersDataSource
      .getRepository(ArenaTeam)
      .createQueryBuilder('arena_team')
      .innerJoinAndSelect(Characters, 'c', 'c.guid = arena_team.captainGuid')
      .select([
        'c.name AS captainName',
        'c.race AS captainRace',
        'c.gender AS captainGender',
        'c.class AS captainClass',
        'arena_team.*',
      ])
      .where('arena_team.arenaTeamId = :arenaTeamId', { arenaTeamId })
      .getRawMany();
  }

  @Get('/arena_team/type/:type/')
  async arena_team(@Param('type', ParseIntPipe) type: number) {
    return await this.charactersDataSource
      .getRepository(ArenaTeam)
      .createQueryBuilder('arena_team')
      .innerJoinAndSelect(Characters, 'c', 'c.guid = arena_team.captainGuid')
      .select([
        'c.name AS captainName',
        'c.race AS captainRace',
        'c.gender AS captainGender',
        'c.class AS captainClass',
        'arena_team.*',
      ])
      .where('arena_team.type = :type', { type })
      .orderBy({ 'arena_team.rating': 'DESC' })
      .getRawMany();
  }

  @Get('/arena_team_member/:arenaTeamId')
  async arena_team_member(
    @Param('arenaTeamId', ParseIntPipe) arenaTeamId: number,
  ) {
    return await this.charactersDataSource
      .getRepository(ArenaTeamMember)
      .createQueryBuilder('arena_team_member')
      .innerJoinAndSelect(Characters, 'c', 'c.guid = arena_team_member.guid')
      .innerJoinAndSelect(
        ArenaTeam,
        'at',
        'at.arenaTeamId = arena_team_member.arenaTeamId',
      )
      .leftJoinAndSelect(
        CharacterArenaStats,
        'cas',
        `
                (arena_team_member.guid = cas.guid AND at.type =
                    (CASE cas.slot
                        WHEN 0 THEN 2
                        WHEN 1 THEN 3
                        WHEN 2 THEN 5
                    END)
                )`,
      )
      .select([
        'arena_team_member.*',
        'c.name AS name',
        'c.class AS class',
        'c.race AS race',
        'c.gender AS gender',
        'cas.matchmakerRating as matchmakerRating',
      ])
      .where('at.arenaTeamId = :arenaTeamId', { arenaTeamId })
      .getRawMany();
  }

  /* player arena team */
  @Get('/player_arena_team/:guid')
  async player_arena_team(@Param('guid') guid: number) {
    const charData = await this.charactersDataSource
      .getRepository(Characters)
      .createQueryBuilder('characters')
      .select([
        'characters.guid as guid',
        'characters.name as name',
        'characters.race as race',
        'characters.class as class',
        'characters.level as level',
        'characters.gender as gender',
      ])
      .where('guid=:guid', { guid })
      .getRawOne();

    const arenaTeamsData = await this.charactersDataSource
      .getRepository(ArenaTeamMember)
      .createQueryBuilder('arena_team_member')
      .leftJoinAndSelect(
        ArenaTeam,
        'at',
        'at.arenaTeamId = arena_team_member.arenaTeamId',
      )
      .select([
        'at.arenaTeamId as arenaTeamId',
        'arena_team_member.weekGames as weekGames',
        'arena_team_member.weekWins as weekWins',
        'arena_team_member.seasonGames as seasonGames',
        'arena_team_member.seasonWins as seasonWins',
        'arena_team_member.personalRating as personalRating',
        'at.weekGames as arenaTeamWeekGames',
        'at.name as arenaTeamName',
        'at.type as arenaType',
      ])
      .where('arena_team_member.guid=:guid', { guid })
      .orderBy({ 'at.type': 'ASC' })
      .getRawMany();

    const characterArenaStats = await this.charactersDataSource
      .getRepository(CharacterArenaStats)
      .createQueryBuilder('character_arena_stats')
      .select([
        'character_arena_stats.guid as guid',
        'character_arena_stats.slot as slot',
        'character_arena_stats.matchMakerRating as matchMakerRating',
        'character_arena_stats.maxMMR as maxMMR',
      ])
      .where('character_arena_stats.guid=:guid', { guid })
      .getRawMany();

    return {
      playerData: charData,
      arenaTeamsData,
      characterArenaStats,
    };
  }

  @Get('search/worldstates')
  async search_worldstates(
    @Query() param: Worldstates,
  ): Promise<Worldstates[]> {
    return this.charactersService.search_worldstates(param);
  }

  @Get('/recoveryItemList/:guid')
  @UseGuards(AuthGuard)
  async recoveryItemList(
    @Param('guid', ParseIntPipe) guid: number,
    @Account('id') accountId: number,
  ): Promise<RecoveryItem[]> {
    return this.charactersService.recoveryItemList(guid, accountId);
  }

  @Post('/recoveryItem')
  @UseGuards(AuthGuard)
  async recoveryItem(
    @Body(ValidationPipe) recoveryItemDto: RecoveryItemDTO,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.recoveryItem(recoveryItemDto, accountId);
  }

  @Get('/recoveryHeroList')
  @UseGuards(AuthGuard)
  async recoveryHeroList(
    @Account('id') accountId: number,
  ): Promise<Characters[]> {
    return this.charactersService.recoveryHeroList(accountId);
  }

  @Post('/recoveryHero')
  @UseGuards(AuthGuard)
  async recoveryHero(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.recoveryHero(charactersDto, accountId);
  }

  @Patch('/unban')
  @UseGuards(AuthGuard)
  async unban(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.unban(charactersDto, accountId);
  }

  @Post('/rename')
  @UseGuards(AuthGuard)
  async rename(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.rename(charactersDto, accountId);
  }

  @Post('/customize')
  @UseGuards(AuthGuard)
  async customize(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.customize(charactersDto, accountId);
  }

  @Post('/changeFaction')
  @UseGuards(AuthGuard)
  async changeFaction(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.changeFaction(charactersDto, accountId);
  }

  @Post('/changeRace')
  @UseGuards(AuthGuard)
  async changeRace(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.changeRace(charactersDto, accountId);
  }

  @Post('/boost')
  @UseGuards(AuthGuard)
  async boost(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.boost(charactersDto, accountId);
  }

  @Post('/unstuck')
  @UseGuards(AuthGuard)
  async unstuck(
    @Body() charactersDto: CharactersDto,
    @Account('id') accountId: number,
  ) {
    return this.charactersService.unstuck(charactersDto, accountId);
  }

  /* Achievements */

  @Get('/character_achievement')
  characterAchievement(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('name') name?: string,
  ) {
    const p = Math.max(1, +(page || 1));
    const l = Math.min(100, Math.max(1, +(limit || 25)));
    return this.charactersService.getCharacterAchievements(p, l, name);
  }

  @Get('/character_achievement/:guid')
  async characterAchievementByGuid(
    @Param('guid') guid: number,
    @Query('category') category?: number,
  ) {
    return this.charactersService.getCharacterAchievementByGuid(
      +guid,
      category !== undefined ? +category : undefined,
    );
  }

  @Get('/achievement_progress')
  async achievementProgress(
    @Query('guid') guid?: number,
    @Query('category') category?: number,
  ) {
    return this.charactersService.getAchievementProgress(
      guid !== undefined ? +guid : undefined,
      category !== undefined ? +category : undefined,
    );
  }

  @Get('/achievement_category')
  async achievementCategories() {
    return this.charactersService.getAchievementCategories();
  }

  @Get('/achievement_category/:id')
  async achievementCategory(@Param('id') id: number) {
    return this.charactersService.getAchievementCategory(+id);
  }

  @Get('/achievement')
  async achievements(
    @Query('category') category?: string,
    @Query('faction') faction?: string,
  ) {
    if (category !== undefined) {
      return this.charactersService.getAchievementsByCategory(
        +category,
        faction,
      );
    }
    return this.charactersService.getAllAchievements(faction);
  }

  @Get('/log_arena_fights')
  async getLogArenaFights(
    @Query() query: LogArenaFightsQueryDto,
  ): Promise<Paginated<LogArenaFightResponse>> {
    return this.charactersService.getLogArenaFights(query);
  }

  @Get('/log_arena_fights_stats/:fight_id')
  async getLogArenaFightsStats(
    @Param('fight_id') fight_id: number,
  ): Promise<LogArenaFightsStatsResponse> {
    return this.charactersService.getLogArenaFightStats(fight_id);
  }

  @Get('/players_monthly_games')
  async getPlayersMonthlyGames(
    @Query('excludeType') excludeType?: number | number[],
    @Query('month') month?: number,
    @Query('year') year?: number,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.charactersService.getPlayersMonthlyGames(
      excludeType,
      month,
      year,
      page !== undefined ? +page : undefined,
      limit !== undefined ? +limit : undefined,
    );
  }

  @Get('/challenge_modes/leaderboard')
  async getChallengeModesLeaderboard(
    @Query(new ValidationPipe({ transform: true, whitelist: true }))
    query: ChallengeModesLeaderboardQueryDto,
  ): Promise<Paginated<ChallengeModeCharacter>> {
    return this.charactersService.getChallengeModesLeaderboard(query);
  }

  @Get('/challenge_modes/stats')
  async getChallengeModesStats(): Promise<ChallengeModeStats[]> {
    return this.charactersService.getChallengeModesStats();
  }

  @Get('/:guid')
  async getCharacterById(@Param('guid') guid: number) {
    return this.charactersService.getCharacterById(+guid);
  }
}
