import { describe, expect, it } from 'vitest';
import { handsetScale } from './handset-viewport';
import { scaledLength, scaledMedia } from './handset-styles';

const phone = {
  layoutWidth: 980,
  visibleWidth: 980,
  viewportScale: 393 / 980,
  screenWidth: 393,
  screenHeight: 873,
};

describe('wide virtual viewport on a handset', () => {
  it.each([320, 360, 393, 412, 430])(
    'fits a %ipx phone without cancelling pinch zoom',
    (width) => {
      const device = {
        ...phone,
        screenWidth: width,
        viewportScale: width / 980,
      };
      const scale = handsetScale(device);
      expect(device.layoutWidth / scale).toBeCloseTo(width);
      expect(
        handsetScale({
          ...device,
          visibleWidth: 490,
          viewportScale: device.viewportScale * 2,
        }),
      ).toBe(scale);
    },
  );

  it('uses the visual width if the browser reports a desktop screen', () => {
    expect(handsetScale({ ...phone, screenWidth: 980 })).toBeCloseTo(980 / 393);
  });

  it('recognises a tall touch display with masked scale and screen width', () => {
    expect(
      handsetScale({
        ...phone,
        screenWidth: 980,
        screenHeight: 2080,
        viewportScale: 1,
      }),
    ).toBeCloseTo(980 / 390);
  });

  it('accounts for rotation in wide mode', () => {
    expect(
      handsetScale({
        ...phone,
        screenWidth: 844,
        screenHeight: 390,
        viewportScale: 844 / 980,
      }),
    ).toBeCloseTo(980 / 844);
  });

  it.each([
    [393, 873],
    [844, 390],
    [768, 1024],
    [980, 1400],
    [1024, 1366],
    [1440, 900],
  ])('keeps ordinary %ix%i layouts at native size', (width, height) => {
    const device = {
      layoutWidth: width,
      visibleWidth: width,
      screenWidth: width,
      screenHeight: height,
      viewportScale: 1,
    };
    expect(handsetScale(device)).toBe(1);
    expect(
      handsetScale({ ...device, visibleWidth: width / 2, viewportScale: 2 }),
    ).toBe(1);
  });

  it('keeps a zero-sized view suspended rather than deriving an infinite scale', () => {
    expect(handsetScale({ ...phone, visibleWidth: 0, viewportScale: 0 })).toBe(
      1,
    );
  });
});

describe('handset layout units', () => {
  it('adjusts both forms of breakpoint but preserves unrelated media features', () => {
    expect(
      scaledMedia(
        'screen and (30rem <= width < 48rem) and (height < 30em) and (pointer: coarse), (max-width: 640px)',
        2,
      ),
    ).toBe(
      'screen and (60rem <= width < 96rem) and (height < 60em) and (pointer: coarse), (max-width: 1280px)',
    );
    expect(
      scaledMedia(
        'print, (min-resolution: 2dppx), (orientation: landscape)',
        2,
      ),
    ).toBe('print, (min-resolution: 2dppx), (orientation: landscape)');
  });
  it('keeps the sheet, safe area and viewport-relative sizes inside the physical window', () => {
    expect(
      scaledLength(
        'min(90vw, 22rem) calc(100dvh - env(safe-area-inset-bottom) - 16px)',
        2.5,
      ),
    ).toBe('min(36vw, 22rem) calc(40dvh - env(safe-area-inset-bottom) - 16px)');
  });
});
