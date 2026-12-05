'use client';

import * as React from 'react';
import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PasswordStrengthMeterProps {
  password: string;
}

const RULES = [
  { label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
  { label: 'One uppercase letter', test: (p: string) => /[A-Z]/.test(p) },
  { label: 'One lowercase letter', test: (p: string) => /[a-z]/.test(p) },
  { label: 'One number', test: (p: string) => /[0-9]/.test(p) },
  { label: 'One special character', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

export function PasswordStrengthMeter({ password }: PasswordStrengthMeterProps) {
  if (!password) return null;

  const passedCount = RULES.filter((r) => r.test(password)).length;
  const strengthLabel =
    passedCount <= 2
      ? 'Weak'
      : passedCount <= 4
        ? 'Fair'
        : 'Strong';
  const barColor =
    passedCount <= 2
      ? 'bg-destructive'
      : passedCount <= 4
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Password strength</span>
        <span
          className={cn(
            'font-medium',
            passedCount <= 2
              ? 'text-destructive'
              : passedCount <= 4
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400',
          )}
        >
          {strengthLabel} ({passedCount}/{RULES.length})
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className={cn('h-full transition-all duration-200', barColor)}
          style={{ width: `${(passedCount / RULES.length) * 100}%` }}
        />
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] pt-1">
        {RULES.map((rule) => {
          const ok = rule.test(password);
          return (
            <li
              key={rule.label}
              className={cn(
                'flex items-center gap-1.5',
                ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground',
              )}
            >
              {ok ? <Check className="h-3 w-3 shrink-0" /> : <X className="h-3 w-3 shrink-0" />}
              <span>{rule.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
