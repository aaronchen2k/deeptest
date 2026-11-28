import Image from 'next/image';
import {cn} from '@/lib/utils';

export function BrandLogo({
  className,
  alt = 'DeepTest',
}: {
  className?: string;
  alt?: string;
}): React.JSX.Element {
  return (
    <span className={cn('inline-flex shrink-0 items-center', className)}>
      <Image
        src="/brand/logo-light.png"
        alt={alt}
        width={238}
        height={56}
        className="h-full w-auto dark:hidden"
      />
      <Image
        src="/brand/logo-dark.png"
        alt=""
        aria-hidden="true"
        width={238}
        height={56}
        className="hidden h-full w-auto dark:block"
      />
    </span>
  );
}
