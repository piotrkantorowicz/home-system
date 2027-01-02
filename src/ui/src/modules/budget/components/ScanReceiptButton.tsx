import { ACCEPTED_IMAGE_TYPES } from '@shared/assistant/downscaleImage';
import { Button } from '@shared/components/ui';
import { Camera } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

interface ScanReceiptButtonProps {
  isPending: boolean;
  disabled: boolean;
  onPhoto: (photo: File) => void;
}

/** Opens the camera on a phone and the file picker on a computer. */
export function ScanReceiptButton({ isPending, disabled, onPhoto }: ScanReceiptButtonProps) {
  const { t } = useTranslation('budget');
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(',')}
        capture="environment"
        className="hidden"
        aria-label={t('scan_photo')}
        onChange={(event) => {
          // Not a field of the form around it.
          event.stopPropagation();
          const photo = event.target.files?.[0];
          // The same photo can be chosen again after a failure.
          event.target.value = '';
          if (photo) onPhoto(photo);
        }}
      />
      <Button
        type="button"
        variant="outline"
        className="w-full gap-2 max-md:min-h-11"
        disabled={disabled || isPending}
        onClick={() => input.current?.click()}
      >
        <Camera className="size-4" />
        {t(isPending ? 'scan_reading' : 'scan_receipt')}
      </Button>
    </>
  );
}
