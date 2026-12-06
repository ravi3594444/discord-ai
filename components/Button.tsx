'use client';

import React from 'react';
import { Loader2, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'rich' | 'glass' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'btn-sm',
  md: 'btn-md',
  lg: 'btn-lg',
};

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  rich: 'btn-rich',
  glass: 'btn-glass',
  ghost: 'btn-ghost',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn('btn-base', SIZE_CLASSES[size], VARIANT_CLASSES[variant], className)}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

interface SplitPrimaryButtonProps {
  label: string;
  icon?: React.ReactNode;
  onPrimaryClick: () => void;
  menuLabel: string;
  menuOpen: boolean;
  onToggleMenu: () => void;
  size?: 'sm' | 'md' | 'lg';
}

export function SplitPrimaryButton({
  label,
  icon,
  onPrimaryClick,
  menuLabel,
  menuOpen,
  onToggleMenu,
  size = 'sm',
}: SplitPrimaryButtonProps) {
  const heightClass =
    size === 'lg'
      ? 'h-[48px] text-[15px]'
      : size === 'md'
        ? 'h-[42px] text-[14px]'
        : 'h-[38px] text-[13px]';

  return (
    <div
      className={cn(
        'split-primary-shell inline-flex items-stretch rounded-full shrink-0',
        heightClass
      )}
    >
      <button
        type="button"
        onClick={onPrimaryClick}
        className="inline-flex items-center gap-2 rounded-l-full pl-[14px] sm:pl-[16px] pr-[11px] sm:pr-[13px] font-display font-medium tracking-[-0.005em] [word-spacing:0.03em] whitespace-nowrap transition-transform duration-120 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white focus-visible:outline-offset-2 cursor-pointer"
      >
        {icon}
        <span>{label}</span>
      </button>
      <span
        className="w-px self-stretch bg-white/18 dark:bg-black/15"
        aria-hidden="true"
      />
      <button
        type="button"
        aria-label={menuLabel}
        aria-expanded={menuOpen}
        onClick={onToggleMenu}
        className="inline-flex w-[38px] sm:w-[42px] items-center justify-center rounded-r-full transition-transform duration-120 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white focus-visible:outline-offset-2 cursor-pointer"
      >
        <ChevronDown
          className={cn(
            'h-4 w-4 transition-transform duration-150',
            menuOpen && 'rotate-180'
          )}
          aria-hidden="true"
        />
      </button>
    </div>
  );
}
