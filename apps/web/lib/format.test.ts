import { describe, expect, it } from 'vitest';

import {
  asOfClose,
  daysAgo,
  direction,
  duration,
  inr,
  inrCompact,
  inrWhole,
  istDate,
  istShortY,
  pct,
  prettyMerchant,
  stalenessLabel,
  signedInr,
} from './format';

describe('inr', () => {
  it('groups in the Indian system', () => {
    expect(inr(124300.5)).toBe('₹1,24,300.50');
    expect(inrWhole(124300.5)).toBe('₹1,24,301');
  });
});

describe('inrCompact', () => {
  it('uses crore / lakh / k thresholds', () => {
    expect(inrCompact(23_45_00_000)).toBe('₹23.45 Cr');
    expect(inrCompact(3_40_000)).toBe('₹3.4 L');
    expect(inrCompact(8_200)).toBe('₹8.2k');
    expect(inrCompact(640)).toBe('₹640');
  });
  it('keeps the sign', () => {
    expect(inrCompact(-3_40_000)).toBe('-₹3.4 L');
  });
});

describe('pct', () => {
  it('adds an explicit sign and one decimal', () => {
    expect(pct(0.008)).toBe('+0.8%');
    expect(pct(-0.012)).toBe('−1.2%');
    expect(pct(0)).toBe('0.0%');
  });
});

describe('signedInr', () => {
  it('signs the absolute rupee delta', () => {
    expect(signedInr(12400)).toBe('+₹12,400');
    expect(signedInr(-3100)).toBe('−₹3,100');
  });
});

describe('direction', () => {
  it('classifies for colour choice', () => {
    expect(direction(5)).toBe('gain');
    expect(direction(-5)).toBe('loss');
    expect(direction(0)).toBe('flat');
  });
});

describe('IST dates', () => {
  it('formats in Asia/Kolkata regardless of runtime tz', () => {
    // 2026-09-08T20:00:00Z is 2026-09-09 01:30 IST — must read as the 9th (a Wednesday).
    expect(istDate('2026-09-08T20:00:00Z')).toBe('Wednesday, 9 Sep');
  });
  it('produces the as-of-close honesty string', () => {
    expect(asOfClose('2026-09-08T20:00:00Z')).toBe("as of Wednesday's close");
  });
});

describe('duration', () => {
  it('formats mm:ss', () => {
    expect(duration(48)).toBe('0:48');
    expect(duration(252)).toBe('4:12');
  });
});

describe('prettyMerchant', () => {
  it('title-cases SHOUTING bank merchant strings', () => {
    expect(prettyMerchant('ZOMATO')).toBe('Zomato');
    expect(prettyMerchant('AMAZON PAY IN E COMMERCE')).toBe('Amazon Pay In E Commerce');
    expect(prettyMerchant('BLINKIT')).toBe('Blinkit');
  });
  it('leaves already-cased or punctuated names untouched', () => {
    expect(prettyMerchant('PYU*ZOMATO')).toBe('PYU*ZOMATO');
    expect(prettyMerchant('am.Nord*VPNcom')).toBe('am.Nord*VPNcom');
    expect(prettyMerchant('Blinkit')).toBe('Blinkit');
  });
  it('handles empty/whitespace', () => {
    expect(prettyMerchant('   ')).toBe('Unknown');
  });
});

describe('istShortY', () => {
  const now = new Date('2026-09-14T04:00:00Z'); // 14 Sep 2026 IST

  it('omits the year within the current year', () => {
    expect(istShortY('2026-03-30', now)).toBe('30 Mar');
  });

  it('includes the year outside it — a bare "29 Dec" reads as recent when it is not', () => {
    expect(istShortY('2025-12-29', now)).toBe('29 Dec 2025');
  });
});

describe('daysAgo', () => {
  const now = new Date('2026-09-14T04:00:00Z');

  it('counts calendar days in the past as positive', () => {
    expect(daysAgo('2026-09-02', now)).toBe(12);
  });

  it('is negative for future dates', () => {
    expect(daysAgo('2026-09-20', now)).toBe(-6);
  });
});

describe('stalenessLabel', () => {
  const now = new Date('2026-09-14T04:00:00Z');

  it('stays quiet for a recent figure', () => {
    expect(stalenessLabel('2026-09-02', now)).toBeNull();
  });

  it('flags a months-old balance', () => {
    expect(stalenessLabel('2025-12-29', now)).toBe('9 months old');
  });

  it('flags a year-old figure in years', () => {
    expect(stalenessLabel('2025-02-01', now)).toBe('over 1 year old');
  });
});

describe('stalenessLabel pluralisation', () => {
  it('says "1 month old", not "1 months old"', () => {
    // 40 days, with the threshold lowered so the case is about the wording.
    expect(stalenessLabel('2026-08-05', new Date('2026-09-14T04:00:00Z'), 30)).toBe('1 month old');
  });
});
