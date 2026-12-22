import { describe, expect, it } from 'vitest';
import { getPreviousReportingDate, getReportingDate } from './reportingDate';

describe('Bangladesh 9 AM reporting-day rollover', () => {
  it('keeps the previous reporting date until 08:59:59 Bangladesh time', () => {
    expect(getReportingDate(new Date('2026-12-23T02:59:59.000Z'))).toBe('2026-12-22');
  });

  it('automatically switches to the calendar date at exactly 09:00 Bangladesh time', () => {
    expect(getReportingDate(new Date('2026-12-23T03:00:00.000Z'))).toBe('2026-12-23');
  });

  it('handles midnight before the 9 AM rollover', () => {
    expect(getReportingDate(new Date('2026-12-22T18:00:00.000Z'))).toBe('2026-12-22');
  });

  it('selects the immediately previous order date for IMS', () => {
    expect(getPreviousReportingDate('2026-12-22')).toBe('2026-12-21');
  });
});
