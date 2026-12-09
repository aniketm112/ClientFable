import { BRAND } from '../lib/brand'
import { cx } from '../lib/cx'

// Shared ClientFable branding. The symbol keeps its proportions (width and
// height scale together). On narrow screens the wordmark hides and only the
// symbol shows, so the logo never overlaps a menu button or other controls.
//
// tone: 'light' = navy symbol for light backgrounds; 'dark' = white symbol for
// dark navy backgrounds. showWordmark 'auto' hides the word below `sm`.

export function BrandMark({
  tone = 'light',
  className,
  imgClassName = 'size-8',
}: {
  tone?: 'light' | 'dark'
  className?: string
  imgClassName?: string
}) {
  return (
    <img
      src={tone === 'dark' ? BRAND.assets.symbolWhite : BRAND.assets.symbol}
      alt=""
      aria-hidden
      className={cx('shrink-0 object-contain', imgClassName, className)}
      draggable={false}
    />
  )
}

export function BrandLockup({
  tone = 'light',
  subtitle,
  className,
  wordmarkClassName,
  symbolClassName = 'size-9',
  wordmark = 'auto',
}: {
  tone?: 'light' | 'dark'
  subtitle?: string
  className?: string
  wordmarkClassName?: string
  symbolClassName?: string
  /** auto = show wordmark only from sm up; always = always show; never = symbol only */
  wordmark?: 'auto' | 'always' | 'never'
}) {
  const wordCls = wordmark === 'never' ? 'hidden' : wordmark === 'always' ? 'block min-w-0' : 'hidden min-[430px]:block min-w-0'
  return (
    <span className={cx('inline-flex min-w-0 items-center gap-2.5', className)}>
      <BrandMark tone={tone} imgClassName={symbolClassName} />
      <span className={cx(wordCls, wordmarkClassName)}>
        <span
          className={cx(
            'block truncate whitespace-nowrap text-[15px] font-bold leading-tight tracking-tight',
            tone === 'dark' ? 'text-white' : 'text-navy',
          )}
        >
          {BRAND.name}
        </span>
        {subtitle && (
          <span className={cx('block truncate text-[11.5px] leading-tight', tone === 'dark' ? 'text-white/70' : 'text-faint')}>
            {subtitle}
          </span>
        )}
      </span>
    </span>
  )
}
