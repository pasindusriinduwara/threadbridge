import { IsString, Matches, MaxLength } from 'class-validator';

/**
 * Defines the input required to register a device.
 */
export class RegisterDeviceDto {
  @IsString()
  @Matches(/\S/, {
    message: 'Device name must not be empty',
  })
  @MaxLength(100)
  name!: string;
}
