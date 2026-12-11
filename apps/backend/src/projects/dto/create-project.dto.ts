import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/**
 * Defines the input required to create a project.
 */
export class CreateProjectDto {
  @IsString()
  @Matches(/\S/, {
    message: 'Project name must not be empty.',
  })
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;
}
