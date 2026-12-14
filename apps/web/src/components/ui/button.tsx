'use client';

import * as React from 'react';
import { Slot, Slottable } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useUiTranslation } from '@/i18n/locale-context';
import {
  useAccessPermissions,
  useRouteAccess,
} from '@/modules/iam/access-context';

export const buttonVariants = cva(
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary:
          'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/75',
        outline: 'border border-border bg-surface hover:bg-muted',
        ghost: 'hover:bg-muted hover:text-foreground',
        destructive:
          'border border-destructive/30 bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive',
      },
      size: {
        sm: 'min-h-9 rounded-lg px-3 text-xs',
        md: 'min-h-10 px-4',
        lg: 'min-h-12 px-5 text-base',
        icon: 'size-10 min-h-10 p-0',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  permission?: string;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      asChild,
      children,
      className,
      disabled,
      loading,
      permission,
      size,
      variant,
      'aria-label': ariaLabel,
      title,
      ...props
    },
    ref,
  ) => {
    const t = useUiTranslation();
    const permissions = useAccessPermissions();
    const allowedRoute = useRouteAccess();
    if (
      permission &&
      permissions !== undefined &&
      !permissions?.includes(permission)
    )
      return null;
    if (
      asChild &&
      React.isValidElement<{ href?: unknown }>(children) &&
      typeof children.props.href === 'string' &&
      !allowedRoute(children.props.href)
    )
      return null;
    const Component = asChild ? Slot : 'button';
    const operationIconOnly =
      typeof ariaLabel === 'string' &&
      /^(مشاهده|ویرایش|حذف|پیش‌نمایش)(?:\s|$)/.test(ariaLabel);
    const resolvedVariant = operationIconOnly
      ? ariaLabel.startsWith('حذف')
        ? 'destructive'
        : 'outline'
      : variant;
    return (
      <Component
        data-erp-button={operationIconOnly ? 'icon' : (size ?? 'md')}
        className={cn(
          buttonVariants({
            className: cn(
              className,
              operationIconOnly && 'size-10 min-h-10 p-0 text-[0px]',
            ),
            size: operationIconOnly ? 'icon' : size,
            variant: resolvedVariant,
          }),
        )}
        disabled={disabled || loading}
        ref={ref}
        aria-busy={loading || undefined}
        aria-label={ariaLabel === undefined ? undefined : t(ariaLabel)}
        title={
          title !== undefined
            ? t(title)
            : operationIconOnly
              ? t(ariaLabel)
              : undefined
        }
        {...props}
      >
        {loading ? (
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
        ) : null}
        <Slottable>{children}</Slottable>
      </Component>
    );
  },
);
Button.displayName = 'Button';
