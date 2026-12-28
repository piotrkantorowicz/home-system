import { Input } from '@shared/components/ui';
import { FileUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface StatementFileInputProps {
  id: string;
  file: File | null;
  invalid: boolean;
  onSelect: (file: File | null) => void;
}

/**
 * The browser writes its own file button in its own language, so it lies transparent on top of ours:
 * a click, the keyboard, a dropped file and the label still reach the real input.
 */
export function StatementFileInput({ id, file, invalid, onSelect }: StatementFileInputProps) {
  const { t } = useTranslation('budget');

  return (
    <div className="group border-input bg-secondary has-focus-visible:ring-ring has-aria-[invalid=true]:border-destructive text-meta h-42px relative flex items-center gap-3 rounded-md border px-1.5 transition-colors has-focus-visible:ring-2 max-md:h-13">
      <span
        aria-hidden="true"
        className="border-input bg-card group-hover:bg-muted text-label inline-flex h-8 flex-none items-center gap-1.5 rounded-sm border px-3 font-semibold transition-colors max-md:h-10"
      >
        <FileUp className="size-4" />
        {t('import_choose_file')}
      </span>
      <span
        aria-hidden="true"
        className={file ? 'min-w-0 truncate' : 'text-muted-foreground min-w-0 truncate'}
      >
        {file?.name ?? t('import_no_file')}
      </span>
      <Input
        id={id}
        type="file"
        accept=".csv,text/csv"
        aria-invalid={invalid}
        className="absolute inset-0 h-full cursor-pointer opacity-0"
        onChange={(event) => {
          onSelect(event.target.files?.[0] ?? null);
        }}
      />
    </div>
  );
}
