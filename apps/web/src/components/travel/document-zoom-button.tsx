export function DocumentZoomButton({
  enlarged,
  onToggle,
}: {
  enlarged: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="min-h-11 w-full shrink-0 border-b border-border bg-background px-3 text-sm font-medium text-primary print:hidden"
      onClick={onToggle}
    >
      {enlarged ? 'کوچک‌نمایی' : 'بزرگ‌نمایی'}
    </button>
  );
}
