import { describe, expect, it, vi } from 'vitest';

// daily.ts pulls in the database and mailer; the streak walk itself is pure.
vi.mock('../db', () => ({ withCourseContext: vi.fn() }));
vi.mock('../mailer', () => ({
    escapeHtml: (s: string) => s,
    isMailConfigured: () => false,
    paragraphs: (s: string) => s,
    renderEmail: () => '',
    sendMail: vi.fn(),
}));

import { currentStreak } from './daily';
import { longestStreaks, streakDatesText } from './streak';
import { parseEmailAlertSettings, DEFAULT_EMAIL_ALERT_SETTINGS } from './settingsSchema';

type S = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | 'FIELD' | null;

// Newest first, like the job builds it. The id defaults to the date (one session that day).
const d = (date: string, status: S, onLeave = false, id = date) => ({ id, date, status, onLeave });

describe('currentStreak', () => {
    it('counts consecutive absences back from the latest session', () => {
        const s = currentStreak([d('2026-11-12', 'ABSENT'), d('2026-11-11', 'ABSENT'), d('2026-11-10', 'PRESENT')]);
        expect(s).toMatchObject({ type: 'ABSENT', count: 2, startDate: '2026-11-11', endDate: '2026-11-12', startSessionId: '2026-11-11' });
    });

    it('counts consecutive lates separately from absences', () => {
        const s = currentStreak([d('2026-11-12', 'LATE'), d('2026-11-11', 'LATE'), d('2026-11-10', 'ABSENT')]);
        expect(s).toMatchObject({ type: 'LATE', count: 2 });
    });

    it('a late session breaks an absence streak', () => {
        const s = currentStreak([d('2026-11-12', 'ABSENT'), d('2026-11-11', 'LATE'), d('2026-11-10', 'ABSENT')]);
        expect(s).toMatchObject({ type: 'ABSENT', count: 1 });
    });

    it('skips excused, field, approved-leave and unrecorded sessions without breaking the streak', () => {
        const s = currentStreak([
            d('2026-11-13', 'FIELD'),
            d('2026-11-12', 'ABSENT'),
            d('2026-11-11', 'EXCUSED'),
            d('2026-11-10', 'ABSENT', true),
            d('2026-11-09', null),
            d('2026-11-08', 'ABSENT'),
            d('2026-11-07', 'PRESENT'),
        ]);
        expect(s).toMatchObject({ type: 'ABSENT', count: 2, startDate: '2026-11-08', dates: ['2026-11-08', '2026-11-12'] });
    });

    it('counts sessions, not days: several sessions on one day each count', () => {
        // Newest first: the afternoon practice, then the morning class, then yesterday.
        const s = currentStreak([
            d('2026-11-12', 'LATE', false, 'pm'),
            d('2026-11-12', 'LATE', false, 'am'),
            d('2026-11-11', 'LATE', false, 'y'),
            d('2026-11-10', 'PRESENT', false, 'x'),
        ]);
        expect(s).toMatchObject({
            type: 'LATE',
            count: 3,
            startSessionId: 'y',
            dates: ['2026-11-11', '2026-11-12', '2026-11-12'],
        });
    });

    it('a present session in the middle of a day breaks the streak', () => {
        const s = currentStreak([
            d('2026-11-12', 'ABSENT', false, 'pm'),
            d('2026-11-12', 'PRESENT', false, 'am'),
            d('2026-11-11', 'ABSENT', false, 'y'),
        ]);
        expect(s).toMatchObject({ type: 'ABSENT', count: 1, startSessionId: 'pm' });
    });

    it('keeps the same start session while the streak grows, so the dedupe key is stable', () => {
        const before = currentStreak([d('2026-11-11', 'ABSENT', false, 'b'), d('2026-11-10', 'ABSENT', false, 'a')]);
        const after = currentStreak([
            d('2026-11-12', 'ABSENT', false, 'c'),
            d('2026-11-11', 'ABSENT', false, 'b'),
            d('2026-11-10', 'ABSENT', false, 'a'),
        ]);
        expect(before?.startSessionId).toBe('a');
        expect(after?.startSessionId).toBe('a');
    });

    it('returns null when the latest counted session is present', () => {
        expect(currentStreak([d('2026-11-12', 'PRESENT'), d('2026-11-11', 'ABSENT')])).toBeNull();
        expect(currentStreak([d('2026-11-12', 'FIELD')])).toBeNull();
        expect(currentStreak([])).toBeNull();
    });
});

describe('longestStreaks', () => {
    it('finds the longest late and absent runs, oldest first, skipping leave and field', () => {
        const s = longestStreaks([
            d('a', 'ABSENT'),
            d('b', 'ABSENT'),
            d('c', 'FIELD'),
            d('d', 'ABSENT'),
            d('e', 'PRESENT'),
            d('f', 'LATE'),
            d('g', 'LATE'),
            d('h', 'ABSENT'),
        ]);
        expect(s).toEqual({ ABSENT: 3, LATE: 2 });
    });
});

describe('streakDatesText', () => {
    it('lists each date once with its session count', () => {
        expect(streakDatesText(['2026-11-11', '2026-11-12', '2026-11-12'])).toBe('2026-11-11, 2026-11-12 (2টি সেশন)');
    });
});

describe('parseEmailAlertSettings', () => {
    it('falls back to defaults for missing or invalid fields', () => {
        const s = parseEmailAlertSettings({ lateStreakDays: 99, absentStreakDays: 3, staffRecipients: ['A@x.com', 'a@x.com'] });
        expect(s.lateStreakDays).toBe(DEFAULT_EMAIL_ALERT_SETTINGS.lateStreakDays);
        expect(s.absentStreakDays).toBe(3);
        expect(s.staffRecipients).toEqual(['a@x.com']);
        expect(parseEmailAlertSettings(null)).toEqual(DEFAULT_EMAIL_ALERT_SETTINGS);
    });
});
