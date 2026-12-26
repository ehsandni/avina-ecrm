import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  StreamableFile,
} from '@nestjs/common';
import { AuthGuard } from '../../iam/auth.guard';
import { PermissionGuard } from '../../iam/permission.guard';
import { RequirePermissions } from '../../iam/iam.decorators';
import type { AuthenticatedRequest } from '../../iam/iam.types';
import { accountingXlsx, ACCOUNTING_XLSX_MIME } from './accounting.xlsx';
import { AccountingService } from './accounting.service';
import {
  displayText,
  requestDisplayLanguage,
} from '../../common/i18n/language';

@Controller('finance/accounting')
@UseGuards(AuthGuard, PermissionGuard)
@RequirePermissions('finance.read', 'finance.journal.read')
export class AccountingController {
  constructor(
    @Inject(AccountingService) private readonly accounting: AccountingService,
  ) {}
  @Get('books')
  @Header('Cache-Control', 'private, no-store')
  books(@Req() request: AuthenticatedRequest) {
    return this.accounting.books(request.actor);
  }
  @Get('company-balances')
  @Header('Cache-Control', 'private, no-store')
  companyBalances(
    @Req() request: AuthenticatedRequest,
    @Query('year') year?: string,
  ) {
    return this.accounting.companyBalances(request.actor, year);
  }
  @Get('journal-register')
  @Header('Cache-Control', 'private, no-store')
  journalRegister(
    @Query('status') status: string,
    @Query('page') page: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.journalRegister(status, page, request.actor);
  }
  @Post('books')
  @RequirePermissions('finance.read', 'finance.account.manage')
  create(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.accounting.createBook(body, request.actor);
  }
  @Get('books/:bookId')
  @Header('Cache-Control', 'private, no-store')
  snapshot(@Param('bookId') id: string, @Req() request: AuthenticatedRequest) {
    return this.accounting.snapshot(id, request.actor);
  }
  @Get('books/:bookId/subsidiary-mapping-targets')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('finance.read', 'finance.account.manage')
  subsidiaryMappingTargets(
    @Param('bookId') bookId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.subsidiaryMappingTargets(bookId, request.actor);
  }
  @Get('books/:bookId/detail-code-suggestion')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('finance.read', 'finance.account.manage')
  detailCodeSuggestion(
    @Param('bookId') bookId: string,
    @Query('typeId') typeId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.detailCodeSuggestion(bookId, typeId, request.actor);
  }

  @Get('books/:bookId/workflows')
  @Header('Cache-Control', 'private, no-store')
  workflows(@Param('bookId') id: string, @Req() request: AuthenticatedRequest) {
    return this.accounting.workflows(id, request.actor);
  }
  @Get('books/:bookId/reports/contract-activity')
  @Header('Cache-Control', 'private, no-store')
  contractActivity(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.contractActivity(
      id,
      query.number ?? '',
      request.actor,
      query,
    );
  }

  @Get('books/:bookId/daily-posting')
  @Header('Cache-Control', 'private, no-store')
  dailyPosting(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.dailyPosting(id, request.actor, query);
  }
  @Get('books/:bookId/workflow-sources')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('finance.journal.create')
  workflowSources(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.workflowSources(
      id,
      query.search ?? '',
      request.actor,
    );
  }
  @Get('books/:bookId/journals')
  @Header('Cache-Control', 'private, no-store')
  journals(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.journals(id, query, request.actor);
  }
  @Get('books/:bookId/journals/:journalId/export')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('finance.read', 'finance.journal.read', 'finance.export')
  journalForExport(
    @Param('bookId') book: string,
    @Param('journalId') journal: string,
    @Query('periodId') period: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.journalForExport(
      book,
      journal,
      period,
      request.actor,
    );
  }
  @Get('books/:bookId/journals/:journalId/read')
  @Header('Cache-Control', 'private, no-store')
  readJournal(
    @Param('bookId') bookId: string,
    @Param('journalId') journalId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.readJournal(bookId, journalId, request.actor);
  }
  @Get('books/:bookId/reports/trial-balance')
  @Header('Cache-Control', 'private, no-store')
  report(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.report(id, query, request.actor);
  }
  @Get('books/:bookId/reports/trial-balance/export')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions('finance.read', 'finance.journal.read', 'finance.export')
  async exportReport(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    const report = await this.accounting.report(id, query, request.actor);
    const language = requestDisplayLanguage(request);
    return new StreamableFile(
      accountingXlsx(
        [
          displayText('تراز حساب‌ها', language),
          ...(query.priorities && query.statuses && query.statuses !== 'POSTED'
            ? [displayText('پیش‌نمایش اسناد ثبت‌نشده در دفتر', language)]
            : []),
        ].join(' · '),
        (
          report.table?.headers ?? [
            'کد',
            'حساب',
            'مانده اول دوره',
            'بدهکار',
            'بستانکار',
            'مانده پایان',
          ]
        ).map((label) => displayText(label, language)),
        report.table
          ? [...report.table.rows.map((row) => row.values), report.table.totals]
          : report.rows.map((r) => [
              r.code,
              r.title,
              r.opening,
              r.debit,
              r.credit,
              r.balance,
            ]),
        language === 'fa',
      ),
      {
        type: ACCOUNTING_XLSX_MIME,
        disposition: 'attachment; filename="accounting-trial-balance.xlsx"',
      },
    );
  }
  @Get('books/:bookId/reports/turnover')
  @Header('Cache-Control', 'private, no-store')
  turnover(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.turnover(id, query, request.actor);
  }
  @Get('books/:bookId/reports/analytical/:kind')
  @Header('Cache-Control', 'private, no-store')
  analytical(
    @Param('bookId') id: string,
    @Param('kind') kind: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.analyticalReport(id, kind, query, request.actor);
  }
  @Get('books/:bookId/journals/:journalId/events')
  @Header('Cache-Control', 'private, no-store')
  journalEvents(
    @Param('bookId') id: string,
    @Param('journalId') journalId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.journalEvents(id, journalId, request.actor);
  }
  @Get('books/:bookId/financial-events/reconciliation')
  @Header('Cache-Control', 'private, no-store')
  financialReconciliation(
    @Param('bookId') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.financialEventReconciliation(id, request.actor);
  }
  @Get('books/:bookId/financial-events')
  @Header('Cache-Control', 'private, no-store')
  financialEvents(
    @Param('bookId') id: string,
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, string>,
  ) {
    return this.accounting.financialEvents(id, request.actor, query);
  }
  @Get('books/:bookId/sources')
  @Header('Cache-Control', 'private, no-store')
  sources(
    @Param('bookId') id: string,
    @Query() query: Record<string, string>,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.sourceHistory(id, query, request.actor);
  }
  @Post('books/:bookId/actions/:action')
  command(
    @Param('bookId') id: string,
    @Param('action') action: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accounting.command(id, action, body, request.actor);
  }
}
