import { IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

/**
 * Defines the editable fields of an active project.
 */
export class UpdateProjectDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/\S/, {
    message: 'Project name must not be empty.',
  })
  @MaxLength(150)
  name?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(1000)
  description?: string | null;
}
