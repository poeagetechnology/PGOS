import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Public } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { LeadsService } from '../leads/leads.service';

const SOURCES = /^[a-z0-9_-]{1,40}$/;

export class EnquiryDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(160) businessName?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
  // Which website page / social profile link brought the visitor, e.g. "instagram", "facebook".
  @IsOptional() @Matches(SOURCES) source?: string;
  @IsOptional() @IsString() @MaxLength(200) sourceDetail?: string;
  @IsBoolean() consent: boolean;
  // Honeypot: real visitors never see or fill this field.
  @IsOptional() @IsString() @MaxLength(200) hp?: string;
}

const limit = process.env.NODE_ENV === 'test' ? 10_000 : 10;

@Controller('public/enquiries')
export class PublicController {
  constructor(
    private prisma: PrismaService,
    private leads: LeadsService,
  ) {}

  private async company(key: string) {
    const company = await this.prisma.company.findFirst({
      where: { enquiryKey: key, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, orgId: true, name: true, brandColor: true, logoUrl: true },
    });
    if (!company) throw new NotFoundException('Enquiry form not found');
    return company;
  }

  @Public()
  @Get(':key')
  async info(@Param('key', ParseUUIDPipe) key: string) {
    const { name, brandColor, logoUrl } = await this.company(key);
    return { name, brandColor, logoUrl };
  }

  @Public()
  @Throttle({ default: { limit, ttl: 60_000 } })
  @Post(':key')
  @HttpCode(201)
  async submit(@Param('key', ParseUUIDPipe) key: string, @Body() dto: EnquiryDto) {
    const company = await this.company(key);
    if (dto.hp) return { received: true };
    if (!dto.consent) throw new BadRequestException('Consent is required to submit an enquiry');
    if (!dto.email && !dto.phone) throw new BadRequestException('Please provide an email or phone number');
    const { hp, consent, ...data } = dto;
    await this.leads.createFromEnquiry(company.id, company.orgId, { ...data, consentGiven: true });
    return { received: true };
  }
}
