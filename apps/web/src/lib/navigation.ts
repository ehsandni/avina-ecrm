import {
  BarChart3,
  Building2,
  CalendarCheck2,
  CircleDollarSign,
  ClipboardList,
  FileStack,
  FileCheck2,
  Gauge,
  Headphones,
  Headset,
  Handshake,
  HeartHandshake,
  House,
  Inbox,
  Megaphone,
  PackageSearch,
  Settings,
  SlidersHorizontal,
  Ticket,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

import { navigationGroups } from './navigation-groups';
export { navigationGroups } from './navigation-groups';

import { navigationMessages, type NavigationHref } from '../messages/fa';
import {
  getFrappeWorkspace,
  normalizeFrappeWorkspace,
} from '../modules/hr/frappe-workspaces';
import { normalizeSection, screenMeta } from '../modules/hr/hr.model';
import { marketingSections } from '../modules/marketing/model/reference-data';
import { getMasterDataSection } from '../modules/master-data/model/sections';

export const MARKETING_SECTION_CHANGE_EVENT = 'nora:marketing-section-change';

export interface HrBreadcrumbLocation {
  sectionKey: string | null;
  workspaceKey: string | null;
}

const iconByHref: Record<NavigationHref, LucideIcon> = {
  '/customer-affairs/call-center': Headset,
  '/workbench': House,
  '/dashboard': Gauge,
  '/customers': UsersRound,
  '/customer-affairs': Headphones,
  '/reservations': CalendarCheck2,
  '/reservations/reports': BarChart3,
  '/reservations/hotel-rates': Building2,
  '/ticket-management': Ticket,
  '/sales': Handshake,
  '/purchases': PackageSearch,
  '/ticket-purchases': PackageSearch,
  '/finance': CircleDollarSign,
  '/finance/requests': Inbox,
  '/finance/delivery': FileCheck2,
  '/marketing': Megaphone,
  '/organizations': Building2,
  '/human-resources': HeartHandshake,
  '/documents': FileStack,
  '/correspondence': FileStack,
  '/reports': BarChart3,
  '/integrations': SlidersHorizontal,
  '/system': Settings,
  '/master-data': ClipboardList,
};

export const navigationItems = navigationMessages.map((item) => ({
  ...item,
  icon: iconByHref[item.href],
}));

export const groupedNavigationItems = navigationGroups.map((group) => ({
  id: group.id,
  dotClass: group.dotClass,
  title: group.title,
  items: group.hrefs.map((href) =>
    navigationItems.find((item) => item.href === href)!,
  ),
}));

/** A second-level Sales module, separate from the seventeen primary destinations. */
export const salesSubsections = [
  { href: '/sales/ticket-prices', title: 'قیمت گذاری پرواز' },
  { href: '/sales/pricing', title: 'مدیریت پکیج' },
  { href: '/sales/tours', title: 'تعریف تور و خدمات' },
] as const;
export const salesPricingSubsection = salesSubsections[1];

export const navigationAliases = {
  '/reservations/insurance': {
    parentHref: '/reservations',
    title: 'بیمه مسافرتی',
  },
  '/correspondence/incoming': {
    parentHref: '/correspondence',
    title: 'نامه‌های ورودی',
  },
  '/correspondence/outgoing': {
    parentHref: '/correspondence',
    title: 'نامه‌های خروجی',
  },
  '/correspondence/internal': {
    parentHref: '/correspondence',
    title: 'نامه‌های داخلی',
  },
  '/correspondence/internal/send': {
    parentHref: '/correspondence',
    title: 'ارسال نامه داخلی',
  },
  '/correspondence/internal/received': {
    parentHref: '/correspondence',
    title: 'نامه‌های دریافتی',
  },
  '/sales/ticket-prices': {
    parentHref: '/sales',
    title: 'قیمت گذاری پرواز',
  },
  '/sales/pricing': {
    parentHref: '/sales',
    title: 'مدیریت پکیج',
  },
  '/sales/pricing/hotels': {
    parentHref: '/sales',
    title: 'فروش هتل',
  },
  '/sales/pricing/floating': {
    parentHref: '/sales',
    title: 'پکیج‌های شناور',
  },
  '/sales/tours': {
    parentHref: '/sales',
    title: 'تعریف تور و خدمات',
  },
  '/sales/contracts/new': {
    parentHref: '/sales',
    title: 'قرارداد جدید',
  },
  '/hr': {
    parentHref: '/human-resources',
    title: 'منابع انسانی',
  },
  '/users': {
    parentHref: '/system',
    title: 'مدیریت کاربران، نقش‌ها و دسترسی‌ها',
  },
  '/settings': {
    parentHref: '/system',
    title: 'تنظیمات سامانه',
  },
} as const satisfies Record<
  string,
  { parentHref: NavigationHref; title: string }
>;

export function getNavigationItem(pathname: string) {
  const direct = navigationItems.find((item) => item.href === pathname);
  if (direct) return direct;

  const alias = navigationAliases[pathname as keyof typeof navigationAliases];
  if (alias)
    return navigationItems.find((item) => item.href === alias.parentHref);

  return navigationItems.find((item) => pathname.startsWith(`${item.href}/`));
}

export function isNavigationItemActive(href: NavigationHref, pathname: string) {
  return getNavigationItem(pathname)?.href === href;
}

export function getNavigationBreadcrumbs(
  pathname: string,
  marketingSectionKey?: string | null,
  hrLocation?: HrBreadcrumbLocation | null,
) {
  if (pathname === '/profile')
    return [{ href: '/profile', title: 'پروفایل من' }];

  if (pathname.startsWith('/master-data/')) {
    const sectionSlug = pathname.slice('/master-data/'.length).split('/')[0];
    const section = getMasterDataSection(sectionSlug ?? '');
    const parent = navigationItems.find((item) => item.href === '/master-data');
    if (section) {
      return [
        ...(parent ? [{ href: parent.href, title: parent.title }] : []),
        {
          href: `/master-data/${section.slug}`,
          title: section.title,
        },
      ];
    }
  }

  if (pathname === '/marketing' && marketingSectionKey) {
    const parent = navigationItems.find((item) => item.href === '/marketing');
    const section = marketingSections.find(
      (item) => item.key === marketingSectionKey,
    );
    if (parent && section) {
      return [
        { href: parent.href, title: parent.title },
        {
          href: `/marketing?section=${encodeURIComponent(section.key)}`,
          title: section.title,
        },
      ];
    }
  }

  if (pathname === '/hr') {
    const root = { href: '/hr', title: screenMeta.home.title };
    const workspace = normalizeFrappeWorkspace(
      hrLocation?.workspaceKey ?? undefined,
    );
    if (workspace) {
      return [
        root,
        {
          href: `/hr?workspace=${encodeURIComponent(workspace)}`,
          title: getFrappeWorkspace(workspace).title,
        },
      ];
    }

    const section = normalizeSection(hrLocation?.sectionKey ?? undefined);
    if (section === 'home') return [root];
    return [
      root,
      {
        href: `/hr?section=${encodeURIComponent(section)}`,
        title: screenMeta[section].title,
      },
    ];
  }

  const alias = navigationAliases[pathname as keyof typeof navigationAliases];
  if (alias) {
    const parent = navigationItems.find(
      (item) => item.href === alias.parentHref,
    );
    if (
      pathname === '/sales/pricing/floating' ||
      pathname === '/sales/pricing/hotels'
    ) {
      return [
        ...(parent ? [{ href: parent.href, title: parent.title }] : []),
        {
          href: salesPricingSubsection.href,
          title: salesPricingSubsection.title,
        },
        { href: pathname, title: alias.title },
      ];
    }
    if (parent?.title === alias.title) {
      return [{ href: pathname, title: alias.title }];
    }
    return [
      ...(parent ? [{ href: parent.href, title: parent.title }] : []),
      { href: pathname, title: alias.title },
    ];
  }

  const current = navigationItems.find((item) => item.href === pathname);
  return current ? [{ href: current.href, title: current.title }] : [];
}
