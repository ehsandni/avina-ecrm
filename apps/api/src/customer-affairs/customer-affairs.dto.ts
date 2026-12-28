import { Type } from 'class-transformer';
import {
  IsArray,
  ArrayMaxSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const CHANNELS = [
  'PHONE',
  'WEBSITE',
  'REFERRAL',
  'WALK_IN',
  'SOCIAL',
  'EMAIL',
  'CHAT',
  'OTHER',
];
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT', 'CRITICAL'];

export class LeadCustomerConversionDto {
  @IsString() @Length(1, 100) firstName!: string;
  @IsString() @Length(1, 100) lastName!: string;
  @IsString() @Matches(/^[0-9]{10}$/) nationalId!: string;
  @IsInt() @Min(1) expectedVersion!: number;
}

export class MoneyDto {
  @IsOptional() @Matches(/^\d+(?:\.\d{1,4})?$/) minimum?: string | null;
  @IsOptional() @Matches(/^\d+(?:\.\d{1,4})?$/) maximum?: string | null;
  @IsOptional() @Matches(/^[A-Z]{3}$/) currencyCode?: string | null;
  @IsOptional() @IsIn(['TOTAL', 'PER_PERSON']) basis?:
    'TOTAL' | 'PER_PERSON' | null;
  @IsOptional() @IsString() @MaxLength(500) unknownReason?: string | null;
}

export class PassengerCompositionDto {
  @IsInt() @Min(0) adults!: number;
  @IsInt() @Min(0) children!: number;
  @IsInt() @Min(0) infants!: number;
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(17, { each: true })
  childAges?: number[];
}

export class LeadMutationDto {
  @IsString() @Length(3, 200) title!: string;
  @IsString() @Length(1, 160) sourceReference!: string;
  @IsIn(CHANNELS) inboundChannel!: string;
  @IsISO8601({ strict: true }) contactOccurredAt!: string;
  @IsString() @Length(3, 1000) travelNeed!: string;
  @IsOptional() @IsString() @MaxLength(160) originReference?: string | null;
  @IsOptional() @IsString() @MaxLength(160) destinationReference?:
    string | null;
  @IsOptional() @IsISO8601({ strict: true }) travelStart?: string | null;
  @IsOptional() @IsISO8601({ strict: true }) travelEnd?: string | null;
  @IsOptional()
  @IsIn(['EXACT', 'RANGE', 'FLEXIBLE', 'UNKNOWN'])
  datePrecision?: string;
  @IsOptional() @IsString() @MaxLength(240) dateFlexibility?: string | null;
  @IsInt() @Min(1) @Max(100) passengerCount!: number;
  @IsOptional()
  @ValidateNested()
  @Type(() => PassengerCompositionDto)
  passengerComposition?: PassengerCompositionDto;
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  requestedServices?: string[];
  @IsOptional()
  @ValidateNested()
  @Type(() => MoneyDto)
  budget?: MoneyDto | null;
  @IsOptional() @IsString() @MaxLength(1000) specialPreferences?: string | null;
  @IsOptional() @Matches(/^[a-f0-9]{64}$/) contactFingerprint?: string | null;
  @IsOptional() @IsUUID() customerId?: string | null;
  @IsIn(PRIORITIES.slice(0, 4)) priority!: string;
  @IsOptional() @IsUUID() assigneeUserId?: string | null;
  @IsOptional() @IsString() @MaxLength(80) queueCode?: string | null;
  @IsString() @Length(3, 500) nextAction!: string;
  @IsISO8601({ strict: true }) nextActionAt!: string;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class MarketingIntakeDto {
  @IsOptional() @IsString() @Length(1, 100) firstName?: string;
  @IsOptional() @IsString() @Length(1, 100) lastName?: string;
  @IsOptional() @IsISO8601({ strict: true }) entryDate?: string;
  @Matches(/^\+?[0-9][0-9\s-]{8,20}$/) phone!: string;
  @IsString() @Length(1, 80) sourceCategory!: string;
  @IsOptional() @IsUUID() campaignId?: string | null;
  @IsIn(['NEW', 'CONTACTED', 'QUALIFIED', 'NURTURE', 'LOST']) status!: string;
  @IsOptional() @IsUUID() assigneeUserId?: string | null;
  @IsOptional() @IsISO8601({ strict: true }) lastFollowUpAt?: string | null;
}

export class MarketingIntakeScoreDto {
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) ruleIds!: string[];
  @IsInt() @Min(1) expectedVersion!: number;
}

export class MarketingIntakeSourceQueryDto {
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsISO8601({ strict: true }) endsAt!: string;
}

export class TicketReferenceDto {
  @IsIn([
    'SALES_CONTRACT',
    'RESERVATION',
    'PASSENGER',
    'TICKET_DOCUMENT',
    'VOUCHER_DOCUMENT',
    'INVOICE',
    'PAYMENT',
    'OTHER',
  ])
  type!: string;
  @IsString() @Length(1, 160) id!: string;
  @IsOptional() @IsString() @MaxLength(240) label?: string;
}

export class WorkbenchLeaveDto {
  @IsOptional() @IsIn(['استحقاقی', 'استعلاجی']) leaveType?:
    'استحقاقی' | 'استعلاجی';
  @IsOptional() @IsUUID() substituteUserId?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUUID('4', { each: true })
  attachmentIds?: string[];
  @IsISO8601({ strict: true }) from!: string;
  @IsISO8601({ strict: true }) to!: string;
  @IsIn(['روزانه', 'ساعتی']) mode!: 'روزانه' | 'ساعتی';
  @IsOptional() @IsString() @MaxLength(5) startTime?: string;
  @IsOptional() @IsString() @MaxLength(5) endTime?: string;
  @IsOptional() @IsIn(['first', 'second']) half?: 'first' | 'second';
  @IsOptional() @IsString() @MaxLength(800) confirmedBorrow?: string;
  @IsString() @MaxLength(500) reason = '';
  @IsOptional() @IsString() @MaxLength(160) substitute?: string;
}
export class WorkbenchCancelDto {
  @IsInt() @Min(1) version!: number;
  @IsString() @Length(1, 500) reason!: string;
}
export class WorkbenchReviewDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsBoolean() overrideSubstitute?: boolean;
  @IsIn(['APPROVED', 'REJECTED', 'NEEDS_REVISION']) status!:
    'APPROVED' | 'REJECTED' | 'NEEDS_REVISION';
  @IsInt() @Min(1) version!: number;
}

export class WorkbenchCorrectionDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) arrival?: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) departure?: string;
  @IsOptional() @IsInt() @Min(0) attendanceVersion?: number;
}
export class MissionWorkDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) from!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) to!: string;
}
export class WorkbenchMissionDto {
  @IsOptional() @IsBoolean() daily?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => MissionWorkDto)
  workIntervals?: MissionWorkDto[];
  @IsString() @Length(1, 200) destination!: string;
  @IsOptional() @IsString() @Length(3, 500) purpose?: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startTime!: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) endTime!: string;
}
export class WorkbenchPolicyDraftDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => WorkbenchCorrectionDto)
  correction?: WorkbenchCorrectionDto;
  @IsOptional()
  @ValidateNested()
  @Type(() => WorkbenchMissionDto)
  mission?: WorkbenchMissionDto;
  @IsOptional()
  @ValidateNested()
  @Type(() => WorkbenchLeaveDto)
  leave?: WorkbenchLeaveDto;
}
export class WorkbenchRequestDto extends WorkbenchPolicyDraftDto {
  @IsOptional() @IsIn(['advance', 'correction', 'other']) requestKind?:
    'advance' | 'correction' | 'other';
  @IsOptional() @Matches(/^[1-9]\d{0,17}$/) advanceAmountRial?: string;
  @IsString() @Length(3, 200) subject!: string;
  @IsString() @MaxLength(2000) description = '';
  @IsIn(['NORMAL', 'HIGH', 'URGENT']) priority!: 'NORMAL' | 'HIGH' | 'URGENT';
  @IsUUID() organizationUnitId!: string;
  @IsUUID() executionOwnerUserId!: string;
  @IsOptional() @IsString() @MaxLength(200) reference?: string;
}

export class TicketMutationDto {
  @IsString() @Length(3, 200) subject!: string;
  @IsString() @Length(3, 2000) description!: string;
  @IsIn(CHANNELS) channel!: string;
  @IsISO8601({ strict: true }) contactOccurredAt!: string;
  @IsString() @Length(2, 48) category!: string;
  @IsOptional() @IsString() @MaxLength(80) serviceType?: string | null;
  @IsIn(['LOW', 'NORMAL', 'HIGH']) impact!: string;
  @IsIn(['LOW', 'NORMAL', 'HIGH']) urgency!: string;
  @IsIn(PRIORITIES) priority!: string;
  @IsOptional() @IsUUID() customerId?: string | null;
  @IsOptional() @IsUUID() customerOwnerUserId?: string | null;
  @IsOptional() @IsUUID() executionOwnerUserId?: string | null;
  @IsOptional() @IsString() @MaxLength(80) executionUnit?: string | null;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TicketReferenceDto)
  references?: TicketReferenceDto[];
  @IsString() @Length(3, 500) nextAction!: string;
  @IsISO8601({ strict: true }) nextActionAt!: string;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class TimelineDto {
  @IsIn([
    'CALL',
    'MESSAGE',
    'MEETING',
    'NOTE',
    'CUSTOMER_REPLY',
    'ASSIGNMENT',
    'STATUS_CHANGE',
    'ESCALATION',
    'REFERRAL',
  ])
  type!: string;
  @IsOptional() @IsString() @MaxLength(80) outcome?: string | null;
  @IsString() @Length(2, 2000) summary!: string;
  @IsOptional() @IsBoolean() customerVisible?: boolean;
  @IsOptional() @IsString() @MaxLength(32) channel?: string | null;
  @IsOptional() @IsString() @MaxLength(160) recipientReference?: string | null;
  @IsOptional() @IsString() @MaxLength(80) templateVersion?: string | null;
  @IsOptional() @IsIn(['PENDING', 'DELIVERED', 'FAILED']) deliveryStatus?:
    string | null;
  @IsOptional() @IsString() @MaxLength(160) deliveryKey?: string | null;
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  documentVersionIds?: string[];
  @IsOptional() @IsISO8601({ strict: true }) occurredAt?: string;
}

export class LeadTransitionDto {
  @IsIn([
    'CONTACTED',
    'QUALIFYING',
    'NURTURE',
    'QUALIFIED',
    'HANDOFF_PROPOSED',
    'HANDED_OFF',
    'LOST',
  ])
  stage!: string;
  @IsString() @Length(0, 500) reason = '';
  @IsInt() @Min(1) expectedVersion!: number;
  @IsOptional() @IsString() @MaxLength(80) lostReason?: string;
}

export class QualificationDto {
  @IsOptional() @IsInt() @Min(0) @Max(100) conversionProbability?:
    number | null;
  @IsBoolean() travelNeedConfirmed!: boolean;
  @IsBoolean() destinationKnown!: boolean;
  @IsBoolean() timingKnown!: boolean;
  @IsBoolean() budgetDiscussed!: boolean;
  @IsBoolean() decisionMakerReachable!: boolean;
  @IsBoolean() contactable!: boolean;
  @IsInt() @Min(1) expectedVersion!: number;
}

export class HandoffDto {
  @IsInt() @Min(1) expectedVersion!: number;
}
export class HandoffResponseDto {
  @IsIn(['ACCEPTED', 'RETURNED', 'REJECTED']) status!: string;
  @IsOptional() @IsUUID() salesContractId?: string | null;
  @IsString() @Length(0, 500) reason = '';
}

export class ReferralDto {
  @IsString() @Length(2, 80) destinationModule!: string;
  @IsOptional() @IsString() @MaxLength(80) destinationUnit?: string | null;
  @IsOptional() @IsUUID() assignedUserId?: string | null;
  @IsString() @Length(3, 200) title!: string;
  @IsString() @Length(3, 1000) description!: string;
  @IsISO8601({ strict: true }) dueAt!: string;
}

export class ReferralResponseDto {
  @IsOptional() @IsBoolean() overrideSubstitute?: boolean;
  @IsIn(['IN_PROGRESS', 'DONE', 'CANCELLED']) status!: string;
  @IsString() @Length(3, 1000) responseSummary!: string;
}

export class TicketActionDto {
  @IsInt() @Min(1) expectedVersion!: number;
  @IsString() @Length(0, 1000) reason = '';
  @IsOptional() @IsString() @MaxLength(1000) resolutionOutcome?: string;
  @IsOptional() @IsString() @MaxLength(500) closeReason?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3) level?: number;
}

export class TicketTransitionDto {
  @IsIn([
    'TRIAGED',
    'IN_PROGRESS',
    'WAITING_CUSTOMER',
    'WAITING_EXTERNAL',
    'CANCELLED',
  ])
  status!: string;
  @IsInt() @Min(1) expectedVersion!: number;
  @IsString() @Length(0, 1000) reason = '';
}

export class SatisfactionDto {
  @IsInt() @Min(1) @Max(5) score!: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string | null;
}

export class ListQueryDto {
  @IsOptional() @IsISO8601({ strict: true }) createdFrom?: string;
  @IsOptional() @IsISO8601({ strict: true }) createdBefore?: string;
  @IsOptional() @IsIn(['jahanbastan', 'nystkt']) sourceSite?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsString() @MaxLength(48) status?: string;
  @IsOptional() @IsString() @MaxLength(48) stage?: string;
  @IsOptional() @IsString() @MaxLength(16) priority?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsBoolean() @Type(() => Boolean) overdueOnly?: boolean;
  @IsOptional() @IsInt() @Min(1) @Type(() => Number) page?: number;
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  pageSize?: number;
}

export class CorrectiveActionDto {
  @IsIn(['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED']) status!: string;
  @IsString() @IsNotEmpty() @MaxLength(1000) result!: string;
  @IsOptional() @IsString() @MaxLength(1000) effectivenessReview?: string;
  @IsInt() @Min(1) expectedVersion!: number;
}
