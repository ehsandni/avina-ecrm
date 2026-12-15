'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { Input } from '@/components/ui/form-controls';

export function CombinedRoomTypeDialog({
  hotelName,
  onClose,
  onSave,
}: {
  hotelName: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !name.trim()) return;
    setSaving(true);
    setError('');
    try {
      await onSave(name);
      onClose();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'افزودن نوع اتاق انجام نشد.',
      );
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent dir="rtl">
        <DialogTitle>افزودن نوع اتاق به هتل</DialogTitle>
        <DialogDescription>{hotelName.toUpperCase()}</DialogDescription>
        <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
          <label className="grid gap-1">
            نام نوع اتاق
            <Input
              required
              maxLength={160}
              value={name}
              disabled={saving}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={saving || !name.trim()}>
            {saving ? 'در حال افزودن…' : 'ثبت و اتصال به هتل'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
