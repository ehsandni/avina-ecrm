import { navigationAliases, navigationItems } from '@/lib/navigation';
import { englishNavigation, englishNavigationTitle } from '@/messages/en';

const shortcuts = [
  ...Object.entries(navigationAliases)
    .filter(([href]) => href !== '/settings' && href !== '/hr')
    .map(([href, section]) => ({
      href,
      parent: section.parentHref,
      title: section.title,
      english: englishNavigationTitle(href, section.title),
    })),
  {
    href: '/sales/pricing/management',
    parent: '/sales',
    title: 'مدیریت قیمت پکیج‌ها',
    english: 'Package pricing',
  },
  {
    href: '/sales/pricing/generator',
    parent: '/sales',
    title: 'پکیج‌ساز و خروجی تصویر',
    english: 'Package generator and image export',
  },
  {
    href: '/reservations/operations',
    parent: '/reservations',
    title: 'عملیات رزرواسیون',
    english: 'Reservation operations',
  },
  {
    href: '/reservations/processing',
    parent: '/reservations',
    title: 'پردازش رزرواسیون',
    english: 'Reservation processing',
  },
] as const;

function normalize(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\s\u200c]|\p{M}/gu, '');
}

export function searchNavigation(
  query: string,
  english: boolean,
  allowed: (href: string) => boolean,
) {
  const key = normalize(query);
  return navigationItems.flatMap((item) => {
    const translated = englishNavigation[item.href];
    const title = english ? translated.title : item.title;
    const matches = (fa: string, en: string) =>
      normalize(fa).includes(key) || normalize(en).includes(key);
    const links = [];
    if (allowed(item.href) && matches(item.title, translated.title)) {
      links.push({
        href: item.href,
        icon: item.icon,
        title,
        description: english ? translated.description : item.description,
      });
    }
    for (const link of shortcuts) {
      if (
        link.parent === item.href &&
        allowed(link.href) &&
        matches(link.title, link.english)
      ) {
        links.push({
          href: link.href,
          icon: item.icon,
          title: english ? link.english : link.title,
          description: title,
        });
      }
    }
    return links;
  });
}
