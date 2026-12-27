import { cn } from '@shared/lib/utils';
import { type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from './Button';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?:
    | {
        label: string;
        href?: string;
        onClick?: () => void;
      }
    | undefined;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center py-12 text-center', className)}>
      <div className="bg-muted mb-4 rounded-full p-4">
        <Icon className="text-muted-foreground h-8 w-8" />
      </div>
      <h3 className="mb-1 text-lg font-semibold">{title}</h3>
      {description && <p className="text-muted-foreground max-w-sm text-sm">{description}</p>}
      {action &&
        (action.href ? (
          <Button asChild className="mt-4">
            <Link to={action.href}>{action.label}</Link>
          </Button>
        ) : (
          <Button type="button" className="mt-4" onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
    </div>
  );
}
