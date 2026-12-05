import { beforeEach, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type { ReactElement, ReactNode } from 'react';
import { canonicalTestTree } from '@/i18n/test-tree';
import { Button } from '@/components/ui';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { IssuedTicketsWorkspace } from './issued-tickets-workspace';
const state = vi.hoisted(() => ({ values: [] as unknown[], index: 0 }));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useMemo: (f: () => unknown) => f(),
  useState: (initial: unknown) => {
    const index = state.index++;
    if (!(index in state.values))
      state.values[index] = typeof initial === 'function' ? initial() : initial;
    return [
      state.values[index],
      (next: unknown) => {
        state.values[index] =
          typeof next === 'function' ? next(state.values[index]) : next;
      },
    ];
  },
}));
function nodes(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  tree = canonicalTestTree(tree);
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const n = tree as ReactElement<Record<string, unknown>>;
  return [n, ...nodes(n.props.children as ReactNode)];
}
beforeEach(() => {
  state.values = [];
  state.index = 0;
});
it('keeps filter edits pending until explicit Search and submits all filters together', () => {
  const search = vi.fn();
  const render = () => {
    state.index = 0;
    return nodes(
      IssuedTicketsWorkspace({
        tickets: [],
        onDatesChange: search,
        reportOptions: {
          origins: [{ id: 'a', name: 'Origin' }],
          destinations: [{ id: 'b', name: 'Destination' }],
          hotels: [{ id: 'h', name: 'Hotel Example' }],
        },
      }),
    );
  };
  let tree = render();
  const passenger = tree.find(
    (n) => n.props.id === 'issued-passenger' && n.props.onChange,
  )!;
  (passenger.props.onChange as (e: unknown) => void)({
    target: { value: 'Passenger' },
  });
  expect(search).not.toHaveBeenCalled();
  tree = render();
  const hotel = tree.find(
    (n) => n.type === SearchCombobox && n.props.id === 'report-hotel',
  )!;
  (hotel.props.onValueChange as (value: string) => void)('h');
  expect(search).not.toHaveBeenCalled();
  tree = render();
  const action = tree.find(
    (n) => n.type === Button && n.props.children === 'جست‌وجو',
  )!;
  (action.props.onClick as () => void)();
  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({
      passenger: 'Passenger',
      hotelId: 'h',
      serviceKind: 'HOTEL',
      page: 1,
    }),
  );
});

it('uses the shared searchable control for service, hotel and date basis without early requests', () => {
  const search = vi.fn();
  const tree = nodes(
    IssuedTicketsWorkspace({ tickets: [], onDatesChange: search }),
  );
  for (const id of ['report-service', 'report-hotel', 'report-date-basis']) {
    const control = tree.find(
      (n) => n.props.id === id && n.type === SearchCombobox,
    );
    expect(control).toBeDefined();
    expect(control?.props.options).toBeInstanceOf(Array);
  }
  const basis = tree.find(
    (n) => n.props.id === 'report-date-basis' && n.type === SearchCombobox,
  )!;
  (basis.props.onValueChange as (value: string) => void)('TRAVEL');
  expect(search).not.toHaveBeenCalled();
});

it('opens the floating report from beside Search for flights only', () => {
  const search = vi.fn();
  const render = () => {
    state.index = 0;
    return nodes(
      IssuedTicketsWorkspace({
        tickets: [],
        onDatesChange: search,
        floatingReport: <div id="floating-report" />,
      }),
    );
  };
  const toggle = (tree: ReturnType<typeof render>) =>
    tree.find(
      (node) => node.type === 'input' && node.props.type === 'checkbox',
    );
  const panel = (tree: ReturnType<typeof render>) =>
    tree.find((node) => node.props.id === 'floating-report');
  const selectService = (tree: ReturnType<typeof render>, value: string) => {
    const control = tree.find(
      (node) =>
        node.type === SearchCombobox && node.props.id === 'report-service',
    )!;
    (control.props.onValueChange as (value: string) => void)(value);
  };

  let tree = render();
  const checkbox = toggle(tree)!;
  const searchIndex = tree.findIndex(
    (node) => node.type === Button && node.props.children === 'جست‌وجو',
  );
  expect(tree.indexOf(checkbox)).toBeGreaterThan(searchIndex);
  expect(checkbox.props.checked).toBe(false);
  expect(panel(tree)).toBeUndefined();

  (checkbox.props.onChange as (event: unknown) => void)({
    target: { checked: true },
  });
  tree = render();
  expect(panel(tree)).toBeDefined();
  selectService(tree, 'HOTEL');
  tree = render();
  expect(toggle(tree)).toBeUndefined();
  expect(panel(tree)).toBeUndefined();
  selectService(tree, 'FLIGHT');
  tree = render();
  expect(toggle(tree)?.props.checked).toBe(false);
  expect(panel(tree)).toBeUndefined();
  expect(search).not.toHaveBeenCalled();
});
