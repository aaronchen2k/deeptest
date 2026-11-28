import Image from 'next/image';
import {cn} from '@/lib/utils';

export function BrandMark({className}: {className?: string}): React.JSX.Element {
  return (
    <span
      className={cn('relative inline-grid size-8 shrink-0 place-items-center', className)}
      aria-hidden="true"
    >
      <Image
        src="/brand/brand-mark.png"
        alt=""
        width={57}
        height={53}
        className="size-full object-contain"
      />
    </span>
  );
}
