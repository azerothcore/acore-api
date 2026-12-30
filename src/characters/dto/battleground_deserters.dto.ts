import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class BattlegroundDesertersParamsDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  count: number;
}

export class BattlegroundDesertersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  from?: number = 0;

  @IsOptional()
  @IsString()
  name?: string;
}
