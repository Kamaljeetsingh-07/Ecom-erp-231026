'use client';

import { Plus, X, GripVertical } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Props = {
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
};

export function RepeaterField({ values, onChange, placeholder }: Props) {
  const items = Array.isArray(values) ? values : values ? [values] : [];

  const add = () => {
    onChange([...items, '']);
  };

  const remove = (index: number) => {
    onChange(items.filter((_, i) => i !== index));
  };

  const update = (index: number, val: string) => {
    const next = [...items];
    next[index] = val;
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2 group">
          <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground/40" />
          <Input
            value={item}
            onChange={(e) => update(i, e.target.value)}
            placeholder={placeholder ?? `Item ${i + 1}`}
            className="h-9"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => remove(i)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={add}
        className={cn('w-full border-dashed', items.length === 0 && 'border-muted-foreground/30')}
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        {items.length === 0 ? 'Add first item' : 'Add another'}
      </Button>
    </div>
  );
}
