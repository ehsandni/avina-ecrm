import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  hrBranchName,
  isWorkbenchSubstituteGrade,
  type AuthenticatedActor,
  type WorkbenchRequestOptionsV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import { HrWorkbenchRequestUnits } from '../hr/hr-workbench-request-units';
import { IamCallCenterDirectory } from './iam-call-center-directory';

/** Public IAM account directory; this never exposes grants, contact data or personnel records. */
@Injectable()
export class IamWorkbenchRequestDirectory {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(HrWorkbenchRequestUnits)
    private readonly units: HrWorkbenchRequestUnits,
    @Inject(IamCallCenterDirectory)
    private readonly callAccounts: IamCallCenterDirectory = new IamCallCenterDirectory(
      database,
    ),
  ) {}

  /** Authoritative current team: own active HR unit, intersected with this branch. */
  async callCenterTeam(
    actor: AuthenticatedActor,
    branchId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.database.client;
    if (tx)
      await tx.$queryRaw`SELECT user_id FROM iam_user_profiles WHERE user_id=${actor.userId}::uuid FOR SHARE`;
    const account = await client.user.findFirst({
      where: {
        id: actor.userId,
        status: 'ACTIVE',
        b2bOrganizationUser: null,
        branches: { some: { branchId, branch: { isActive: true } } },
      },
      select: { profile: { select: { organizationUnitId: true } } },
    });
    const unitId = account?.profile?.organizationUnitId;
    if (!unitId || !actor.branchIds.includes(branchId)) return [];
    if (tx) {
      await this.units.lock(tx, unitId);
    }
    if (
      !(await this.units.list(branchId, tx)).some((unit) => unit.id === unitId)
    )
      return [];
    // Data responsibility follows current unit membership, not login eligibility:
    // managers must still be able to reassign an inactive colleague's contacts.
    // Recipient selection separately retains active-account/branch/native guards.
    const members = await client.user.findMany({
      where: {
        profile: { organizationUnitId: unitId },
        b2bOrganizationUser: null,
      },
      select: { id: true },
    });
    return members.map((member) => member.id);
  }

  async callCenterOperator(
    actor: AuthenticatedActor,
    branchId: string,
    tx?: Prisma.TransactionClient,
  ) {
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    if (await this.callAccounts.globalCallCenter(actor, tx)) return;
    if (tx) {
      await tx.$queryRaw`SELECT id FROM iam_users WHERE id=${actor.userId}::uuid FOR SHARE`;
      await tx.$queryRaw`SELECT "userId" FROM iam_user_branches WHERE "userId"=${actor.userId}::uuid AND "branchId"=${branchId}::uuid FOR SHARE`;
    }
    const operator = await (tx ?? this.database.client).user.findFirst({
      where: {
        id: actor.userId,
        status: 'ACTIVE',
        b2bOrganizationUser: null,
        branches: { some: { branchId, branch: { isActive: true } } },
      },
      select: { id: true },
    });
    if (!operator) throw new ForbiddenException();
  }

  /** Minimal Call Center branch selector; no IAM administration authority is implied. */
  async callCenterBranches(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('customer_affairs.call_center.read'))
      throw new ForbiddenException();
    return this.database.client.branch.findMany({
      where: { id: { in: [...actor.branchIds] }, isActive: true },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  /** Current employee's authoritative branches, intersected with IAM access. */
  async callCenterEmployeeBranches(actor: AuthenticatedActor) {
    const allowed = await this.callCenterBranches(actor);
    return this.units.employeeBranches(
      actor.userId,
      allowed.map((branch) => branch.id),
    );
  }
  async options(
    actor: AuthenticatedActor,
    branchId: string,
    tx?: Prisma.TransactionClient,
    callCenter = false,
  ): Promise<WorkbenchRequestOptionsV1> {
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    const client = tx ?? this.database.client;
    const approvedGlobal =
      callCenter && (await this.callAccounts.globalCallCenter(actor, tx));
    const operator = await client.user.findFirst({
      where: {
        id: actor.userId,
        status: 'ACTIVE',
        b2bOrganizationUser: null,
        ...(!approvedGlobal
          ? { branches: { some: { branchId, branch: { isActive: true } } } }
          : {}),
      },
      select: { id: true },
    });
    if (!operator) throw new ForbiddenException('شعبه در محدوده دسترسی نیست.');
    const units = await this.units.list(branchId, tx, !callCenter);
    if (!units.length) return { units: [] };
    const members = callCenter ? [] : await this.units.members(branchId, tx);
    const users = await client.user.findMany({
      where: {
        status: 'ACTIVE',
        b2bOrganizationUser: null,
        OR: [
          {
            profile: {
              organizationUnitId: {
                in: [
                  ...new Set(
                    units.flatMap((unit) => [unit.id, ...(unit.aliases ?? [])]),
                  ),
                ],
              },
            },
          },
          ...(members.length
            ? [
                {
                  id: {
                    in: members.flatMap((member) =>
                      member.userId ? [member.userId] : [],
                    ),
                  },
                },
              ]
            : []),
        ],
        branches: { some: { branchId, branch: { isActive: true } } },
      },
      select: {
        id: true,
        displayName: true,
        username: true,
        profile: { select: { organizationUnitId: true } },
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
    return {
      units: units.map((unit) => ({
        id: unit.id,
        name: unit.name,
        users: users
          .filter((user) =>
            callCenter
              ? user.profile?.organizationUnitId === unit.id ||
                (!!user.profile?.organizationUnitId &&
                  unit.aliases?.includes(user.profile.organizationUnitId))
              : members.some(
                  (member) =>
                    member.userId === user.id &&
                    hrBranchName(member.unit) === hrBranchName(unit.name),
                ),
          )
          .map(({ id, displayName, username }) => {
            const employee = members.find((member) => member.userId === id);
            return {
              id,
              displayName,
              username,
              ...(employee?.grade
                ? {
                    jobTitle: [employee.grade, employee.unit]
                      .filter(Boolean)
                      .join(' '),
                  }
                : {}),
            };
          }),
      })),
    };
  }

  async requestBranch(actor: AuthenticatedActor, requested: string) {
    if (!actor.branchIds.includes(requested)) throw new ForbiddenException();
    const branches = await this.units.employeeBranches(
      actor.userId,
      actor.branchIds,
    );
    if (!branches.length || branches.includes(requested)) return requested;
    if (branches.length !== 1 || !actor.branchIds.includes(branches[0]!))
      throw new ForbiddenException('شعبه در محدوده دسترسی نیست.');
    return branches[0]!;
  }

  async missionRecipient(actor: AuthenticatedActor, branchId: string) {
    const route = await this.hrLeaveRecipient(actor, branchId);
    // The HR manager cannot review their own request.
    return route.recipientId === actor.userId
      ? this.leaveRoute(actor, branchId)
      : route;
  }

  async hrLeaveRecipient(actor: AuthenticatedActor, branchId: string) {
    const members = await this.units.members(branchId);
    const options = await this.options(actor, branchId);
    const matches = options.units.flatMap((unit) =>
      unit.users
        .filter(
          (user) =>
            members.some(
              (member) =>
                member.userId === user.id &&
                ['مدیر', 'مدیر ارشد'].includes(member.grade.trim()) &&
                /منابع انسانی|سرمایه انسانی/.test(member.unit),
            ) && /منابع انسانی|سرمایه انسانی/.test(unit.name),
        )
        .map((user) => ({ unitId: unit.id, recipientId: user.id })),
    );
    if (matches.length !== 1)
      throw new BadRequestException(
        'مدیر فعال منابع انسانی در این شعبه به‌صورت یکتا تعریف نشده است.',
      );
    return matches[0]!;
  }
  async leaveRoute(actor: AuthenticatedActor, branchId: string) {
    const members = await this.units.members(branchId);
    const linked = members.filter((member) => member.userId === actor.userId);
    const employee = linked.length === 1 ? linked[0] : undefined;
    const options = await this.options(actor, branchId);
    const hr = (unit: string) => /منابع انسانی|سرمایه انسانی/.test(unit);
    const manager = (grade: string) =>
      ['مدیر', 'مدیر ارشد'].includes(grade.trim());
    const hrManagers = members.filter(
      (member) => hr(member.unit) && manager(member.grade),
    );
    const sameUnit = members.filter(
      (member) =>
        member.unit === employee?.unit &&
        member.organizationBranchId === employee?.organizationBranchId &&
        manager(member.grade),
    );
    const directManager = members.find(
      (member) =>
        member.id === employee?.managerId &&
        manager(member.grade) &&
        member.organizationBranchId === employee?.organizationBranchId,
    );
    const candidates = !employee
      ? []
      : hr(employee.unit) && manager(employee.grade)
        ? members.filter(
            (member) =>
              member.id === employee.managerId &&
              member.unit.trim() === 'مدیریت' &&
              manager(member.grade),
          )
        : manager(employee.grade)
          ? hrManagers
          : employee.managerId
            ? directManager
              ? [directManager]
              : []
            : sameUnit;
    const routes = options.units.flatMap((unit) =>
      unit.users
        .filter(
          (user) =>
            user.id !== actor.userId &&
            candidates.some(
              (member) =>
                member.userId === user.id &&
                hrBranchName(member.unit) === hrBranchName(unit.name),
            ),
        )
        .map((user) => ({ unitId: unit.id, recipientId: user.id })),
    );
    if (routes.length !== 1)
      throw new BadRequestException(
        'مدیر یا گیرنده منابع انسانی برای درخواست مرخصی به‌صورت یکتا تعریف نشده است.',
      );
    return routes[0]!;
  }

  /** Resolve from active employee and unit links on each step. No client-supplied approver. */
  async workPolicyChain(
    actor: AuthenticatedActor,
    branchId: string,
    requesterId: string,
    substituteId?: string,
    tx?: Prisma.TransactionClient,
  ) {
    const members = await this.units.members(branchId, tx);
    const options = await this.options(actor, branchId, tx);
    const person = members.find((p) => p.userId === requesterId);
    if (!person)
      throw new BadRequestException(
        'پرونده فعال کارمند به این شعبه متصل نیست.',
      );
    type Member = typeof person;
    const manager = (p: Member) =>
      ['مدیر', 'مدیر ارشد'].includes(p.grade.trim());
    const hr = (p: Member) =>
      manager(p) && /منابع انسانی|سرمایه انسانی/.test(p.unit);
    const same = (p: Member) =>
      hrBranchName(p.unit) === hrBranchName(person.unit) &&
      p.organizationBranchId === person.organizationBranchId;
    const users = options.units.flatMap((u) =>
      u.users.map((user) => ({ ...user, unitId: u.id, unit: u.name })),
    );
    const actorUser = users.find((u) => u.id === requesterId);
    if (!actorUser || actorUser.username.toLowerCase() === 'danial')
      throw new BadRequestException(
        'ثبت درخواست کارکرد برای این حساب مجاز نیست.',
      );
    const directExecutive = members.some(
      (p) =>
        p.id === person.managerId &&
        manager(p) &&
        users.some(
          (u) => u.id === p.userId && u.username.toLowerCase() === 'danial',
        ),
    );
    const routes: Array<{
      stage: 'substitute' | 'manager' | 'hr' | 'executive';
      unitId: string;
      unit: string;
      userId: string;
      name: string;
    }> = [];
    const append = (
      stage: (typeof routes)[number]['stage'],
      people: Member[],
    ) => {
      const choices = users.filter((u) =>
        people.some(
          (p) =>
            p.userId === u.id && hrBranchName(p.unit) === hrBranchName(u.unit),
        ),
      );
      const user = choices[0];
      if (
        !user ||
        choices.length !== 1 ||
        user.id === requesterId ||
        routes.some((r) => r.userId === user.id)
      )
        throw new BadRequestException(
          'مسئول فعال هر مرحله را در ساختار منابع انسانی به‌صورت یکتا مشخص کنید.',
        );
      routes.push({
        stage,
        userId: user.id,
        unitId: user.unitId,
        unit: user.unit,
        name: user.displayName,
      });
    };
    if (substituteId) {
      if (manager(person) || directExecutive)
        throw new BadRequestException('برای این درخواست جانشین لازم نیست.');
      append(
        'substitute',
        members.filter(
          (p) =>
            same(p) &&
            isWorkbenchSubstituteGrade(p.grade) &&
            p.userId === substituteId,
        ),
      );
    }
    if (hr(person)) {
      append(
        'executive',
        members.filter(
          (p) =>
            manager(p) &&
            users.some(
              (u) => u.id === p.userId && u.username.toLowerCase() === 'danial',
            ),
        ),
      );
    } else {
      if (!manager(person) && !directExecutive) {
        const candidates = members.filter((p) => manager(p) && same(p));
        const direct = candidates.find((p) => p.id === person.managerId);
        // A unit's HR manager performs the final step only once.
        if (!/منابع انسانی|سرمایه انسانی/.test(person.unit))
          append('manager', direct ? [direct] : candidates);
      }
      append('hr', members.filter(hr));
    }
    return routes;
  }
  async isFinalLeaveReviewer(
    branchId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
    senderId?: string,
  ) {
    const members = await this.units.members(branchId, tx);
    return members.some(
      (member) =>
        member.userId === userId &&
        ((/منابع انسانی|سرمایه انسانی/.test(member.unit) &&
          ['مدیر', 'مدیر ارشد'].includes(member.grade.trim())) ||
          (member.unit.trim() === 'مدیریت' &&
            ['مدیر', 'مدیر ارشد'].includes(member.grade.trim()) &&
            members.some(
              (sender) =>
                sender.userId === senderId &&
                sender.managerId === member.id &&
                /منابع انسانی|سرمایه انسانی/.test(sender.unit) &&
                ['مدیر', 'مدیر ارشد'].includes(sender.grade.trim()),
            ))),
    );
  }

  async advanceFinanceRecipient(
    tx: Prisma.TransactionClient,
    actor: AuthenticatedActor,
    branchId: string,
  ) {
    const find = async () => {
      const staff = (await this.units.members(branchId, tx)).filter(
        (person) =>
          person.userId &&
          person.unit.trim() === 'مالی' &&
          person.name.replace(/[\s‌]/g, '').replace(/ي/g, 'ی') === 'عسلشهبازی',
      );
      if (staff.length !== 1)
        throw new BadRequestException(
          'برای ارجاع مساعده، حساب فعال و یکتای عسل شهبازی در این شعبه لازم است.',
        );
      return staff[0]!;
    };
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    // Only the designated internal finance login can receive without an HR file.
    const linked = await this.units.members(branchId, tx);
    if (
      !linked.some(
        (person) =>
          person.name.replace(/[\s‌]/g, '').replace(/ي/g, 'ی') === 'عسلشهبازی',
      )
    ) {
      const financeUnits = (await this.units.list(branchId, tx)).filter(
        (u) => u.name === 'مالی',
      );
      const unit = financeUnits.length === 1 ? financeUnits[0] : undefined;
      if (!unit)
        throw new BadRequestException(
          'واحد فعال عسل شهبازی در این شعبه مشخص نیست.',
        );
      const lookup = () =>
        tx.user.findFirst({
          where: {
            username: 'asal',
            status: 'ACTIVE',
            b2bOrganizationUser: null,
            branches: { some: { branchId, branch: { isActive: true } } },
            profile: { organizationUnitId: unit.id },
          },
          select: { id: true, username: true, displayName: true },
        });
      const account = await lookup();
      if (
        !account ||
        account.id === actor.userId ||
        account.displayName.replace(/[\s‌]/g, '').replace(/ي/g, 'ی') !==
          'عسلشهبازی'
      )
        throw new BadRequestException(
          'برای ارجاع مساعده، حساب فعال و یکتای عسل شهبازی در این شعبه لازم است.',
        );
      const id = account.id;
      await tx.$queryRaw`SELECT id FROM iam_users WHERE id=${id}::uuid FOR SHARE`;
      await tx.$queryRaw`SELECT user_id FROM iam_user_profiles WHERE user_id=${id}::uuid FOR SHARE`;
      await tx.$queryRaw`SELECT "userId" FROM iam_user_branches WHERE "userId"=${id}::uuid AND "branchId"=${branchId}::uuid FOR SHARE`;
      await this.units.lock(tx, unit.id);
      const current = await lookup();
      if (
        current?.id !== id ||
        current.displayName !== account.displayName ||
        (await this.units.hasPersonnelFile(tx, id)) ||
        !(await this.units.list(branchId, tx)).some(
          (u) => u.id === unit.id && u.name === 'مالی',
        )
      )
        throw new BadRequestException(
          'گیرنده مالی تغییر کرد. دوباره تلاش کنید.',
        );
      return { unit, recipient: account };
    }
    const employee = await find();
    const options = await this.options(actor, branchId, tx);
    const units = options.units.filter(
      (unit) =>
        hrBranchName(unit.name) === hrBranchName(employee.unit) &&
        unit.users.some((u) => u.id === employee.userId),
    );
    if (units.length !== 1)
      throw new BadRequestException(
        'واحد فعال عسل شهبازی در این شعبه مشخص نیست.',
      );
    const resolved = await this.resolve(
      tx,
      actor,
      branchId,
      units[0]!.id,
      employee.userId!,
    );
    if ((await find()).userId !== resolved.recipient.id)
      throw new BadRequestException('گیرنده مالی تغییر کرد. دوباره تلاش کنید.');
    return resolved;
  }
  async resolve(
    tx: Prisma.TransactionClient,
    actor: AuthenticatedActor,
    branchId: string,
    unitId: string,
    recipientId: string,
  ) {
    // Share locks serialize against account edits, unit changes and branch removal.
    const ids = [...new Set([actor.userId, recipientId])].sort();
    await tx.$queryRaw`SELECT id FROM iam_users WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`;
    await tx.$queryRaw`SELECT user_id FROM iam_user_profiles WHERE user_id = ${recipientId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT "userId" FROM iam_user_branches WHERE "userId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) AND "branchId" = ${branchId}::uuid ORDER BY "userId" FOR SHARE`;
    await this.units.lock(tx, unitId);
    await this.units.lockEmployee(tx, recipientId, branchId);
    const options = await this.options(actor, branchId, tx);
    const unit = options.units.find((item) => item.id === unitId);
    const recipient = unit?.users.find((user) => user.id === recipientId);
    if (!unit || !recipient)
      throw new BadRequestException(
        'کاربر انتخاب‌شده عضو فعال واحد مقصد در این شعبه نیست؛ فهرست را دوباره بارگذاری کنید.',
      );
    return { unit, recipient };
  }
}
