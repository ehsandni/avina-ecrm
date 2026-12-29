'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { X } from 'lucide-react';
import * as React from 'react';

import { useTabAccess } from '@/modules/iam/access-context';
import { faMessages } from '@/messages/fa';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { useVisibleTab } from './use-visible-tab';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

// Radix observes Escape in the capture phase, before the open picker's
// key handler. Let the first press dismiss just the topmost control.
function dismissInnerControl(event: KeyboardEvent) {
  const file = document.querySelector<HTMLDialogElement>(
    'dialog[data-file-output][open]',
  );
  if (!file && !document.querySelector('[data-erp-picker]')) return false;
  event.preventDefault();
  file?.close();
  return true;
}

export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    showCloseButton?: boolean;
  }
>(
  (
    {
      children,
      className,
      onEscapeKeyDown,
      onInteractOutside,
      onPointerDownOutside,
      showCloseButton = true,
      ...props
    },
    ref,
  ) => (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-sm" />
      <DialogPrimitive.Content
        data-erp-dialog
        className={cn(
          'fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-surface p-4 sm:p-6 shadow-2xl outline-none',
          className,
        )}
        ref={ref}
        onEscapeKeyDown={(event) => {
          if (!dismissInnerControl(event)) onEscapeKeyDown?.(event);
        }}
        onPointerDownOutside={(event) => {
          event.preventDefault();
          onPointerDownOutside?.(event);
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
          onInteractOutside?.(event);
        }}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-erp-close
            className="absolute end-4 top-4 rounded-lg p-2 text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={faMessages.common.close}
          >
            <X aria-hidden="true" className="size-4" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  ),
);
DialogContent.displayName = 'DialogContent';

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    className={cn('text-lg font-bold', className)}
    ref={ref}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    className={cn('mt-2 text-sm leading-7 text-muted-foreground', className)}
    ref={ref}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export const Drawer = DialogPrimitive.Root;
export const DrawerTrigger = DialogPrimitive.Trigger;
export const DrawerClose = DialogPrimitive.Close;

export const DrawerContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ children, className, onEscapeKeyDown, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/45" />
    <DialogPrimitive.Content
      data-erp-drawer
      onEscapeKeyDown={(event) => {
        if (!dismissInnerControl(event)) onEscapeKeyDown?.(event);
      }}
      className={cn(
        'fixed inset-y-0 end-0 z-50 w-[min(88vw,22rem)] overflow-y-auto border-s border-border bg-surface p-4 shadow-2xl outline-none',
        className,
      )}
      ref={ref}
      {...props}
    >
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DrawerContent.displayName = 'DrawerContent';

export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownMenuTrigger = DropdownPrimitive.Trigger;
export const DropdownMenuContent = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Content>
>(({ className, sideOffset = 8, ...props }, ref) => (
  <DropdownPrimitive.Portal>
    <DropdownPrimitive.Content
      className={cn(
        'z-50 min-w-48 max-w-[calc(100vw-2rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-xl border border-border bg-popover p-1 text-sm text-popover-foreground shadow-xl',
        className,
      )}
      ref={ref}
      sideOffset={sideOffset}
      {...props}
    />
  </DropdownPrimitive.Portal>
));
DropdownMenuContent.displayName = 'DropdownMenuContent';

export const DropdownMenuItem = React.forwardRef<
  React.ElementRef<typeof DropdownPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Item>
>(({ className, ...props }, ref) => (
  <DropdownPrimitive.Item
    className={cn(
      'flex min-h-9 cursor-default items-center gap-2 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-muted',
      className,
    )}
    ref={ref}
    {...props}
  />
));
DropdownMenuItem.displayName = 'DropdownMenuItem';

export function Tabs(
  props: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root>,
) {
  const allowed = useTabAccess();
  const values: string[] = [];
  const collect = (children: React.ReactNode) =>
    React.Children.forEach(children, (child) => {
      if (
        !React.isValidElement<{ value?: string; children?: React.ReactNode }>(
          child,
        )
      )
        return;
      if (child.type === TabsTrigger && child.props.value)
        values.push(child.props.value);
      else collect(child.props.children);
    });
  collect(props.children);
  const available = values.filter(allowed);
  const current = props.value ?? props.defaultValue;
  const next = current && !allowed(current) ? available[0] : current;
  const { value, onValueChange } = props;
  React.useEffect(() => {
    if (value !== undefined && next !== undefined && value !== next)
      onValueChange?.(next);
  }, [next, value, onValueChange]);
  return (
    <TabsPrimitive.Root
      {...props}
      {...(props.value !== undefined
        ? { value: next ?? '' }
        : { defaultValue: next ?? '' })}
    />
  );
}
export const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => {
  const list = useVisibleTab(ref);
  return (
    <TabsPrimitive.List
      data-erp-tabs=""
      className={cn(
        'inline-flex max-w-full overflow-x-auto rounded-xl bg-muted p-1',
        className,
      )}
      ref={list}
      {...props}
    />
  );
});
TabsList.displayName = 'TabsList';
export const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => {
  const allowed = useTabAccess();
  if (!allowed(props.value)) return null;
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-surface data-[state=active]:text-foreground data-[state=active]:shadow-sm',
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
TabsTrigger.displayName = 'TabsTrigger';
export const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>((props, ref) => {
  const allowed = useTabAccess();
  return allowed(props.value) ? (
    <TabsPrimitive.Content {...props} ref={ref} />
  ) : null;
});
TabsContent.displayName = 'TabsContent';

export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;
export const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 6, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      className={cn(
        'z-50 rounded-lg bg-foreground px-3 py-1.5 text-xs text-background shadow-lg',
        className,
      )}
      ref={ref}
      sideOffset={sideOffset}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = 'TooltipContent';

interface ConfirmDialogProps {
  trigger: React.ReactNode;
  title: string;
  description: string;
  onConfirm?: () => void;
  destructive?: boolean;
}

export function ConfirmDialog({
  description,
  destructive,
  onConfirm,
  title,
  trigger,
}: ConfirmDialogProps) {
  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="mt-6 flex justify-end gap-3">
          <DialogClose asChild>
            <Button variant="ghost">{faMessages.common.cancel}</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button
              variant={destructive ? 'destructive' : 'primary'}
              onClick={onConfirm}
            >
              {faMessages.common.confirm}
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
