import { describe, expect, it } from 'vitest';
import { getEffectivePermissions } from '@/lib/permissions';
import { correctionOptions, isInRollCall, tally } from '@/lib/attendance';
import {
    bnDigits,
    compareSessions,
    fieldTotals,
    fieldTotalsByStudent,
    formatMinutes,
    groupByDay,
    kindSplit,
    sessionLabel,
    topicSummary,
} from '@/lib/attendanceReport';

describe('new permissions reach the right roles', () => {
    it('a fresh admin gets the report screens', () => {
        const p = getEffectivePermissions('admin', []);
        expect(p).toContain('admin_attendance');
        expect(p).toContain('reports');
    });
    it('a fresh teacher can take the roll call', () => {
        expect(getEffectivePermissions('teacher', [])).toContain('attendance');
    });
    it('an existing user with saved permissions does NOT get them automatically', () => {
        const p = getEffectivePermissions('admin', ['admin_panel']);
        expect(p).not.toContain('reports');
    });
});

describe('who is on the roll call', () => {
    it('calls Running and Completed students, and rows with no status', () => {
        expect(isInRollCall('Running')).toBe(true);
        expect(isInRollCall('Completed')).toBe(true);
        expect(isInRollCall(null)).toBe(true);
        expect(isInRollCall(undefined)).toBe(true);
    });
    it('leaves out Incomplete and Expelled students', () => {
        expect(isInRollCall('Incomplete')).toBe(false);
        expect(isInRollCall('Expelled')).toBe(false);
    });
});

describe('what a correction request may ask for', () => {
    it('offers every status except the one already on the record', () => {
        // Same order as the reviewer's dropdown: Late, Present, On Leave, Absent.
        expect(correctionOptions('ABSENT')).toEqual(['LATE', 'PRESENT', 'EXCUSED']);
        expect(correctionOptions('PRESENT')).toEqual(['LATE', 'EXCUSED', 'ABSENT']);
    });
    it('never offers FIELD to a student, even from a FIELD record', () => {
        expect(correctionOptions('FIELD')).toEqual(['LATE', 'PRESENT', 'EXCUSED', 'ABSENT']);
        expect(correctionOptions('ABSENT')).not.toContain('FIELD');
    });
});

describe('attendance maths', () => {
    it('late counts as attended, excused is excluded', () => {
        expect(tally(['PRESENT', 'LATE', 'ABSENT']).percentage).toBe(66.7);
        expect(tally(['EXCUSED']).percentage).toBeNull();
        expect(tally(['PRESENT', 'EXCUSED']).percentage).toBe(100);
    });
    it('field work counts as attended and is tallied on its own', () => {
        const t = tally(['FIELD', 'ABSENT', 'EXCUSED', 'PRESENT']);
        expect(t).toMatchObject({ field: 1, attended: 2, counted: 3, excused: 1 });
        expect(t.percentage).toBe(66.7);
    });
});

describe('per-session report helpers', () => {
    const at = (date: string, hhmm: string) => `${date}T${hhmm}:00+06:00`;
    const entries = [
        { sessionId: 's1', date: '2026-12-01', takenAt: at('2026-12-01', '09:00'), kind: 'CLASS' as const, subject: 'Excel', status: 'PRESENT' as const },
        { sessionId: 's2', date: '2026-12-01', takenAt: at('2026-12-01', '14:00'), kind: 'PRACTICE' as const, subject: '', status: 'ABSENT' as const },
        { sessionId: 's0', date: '2026-12-01', takenAt: at('2026-12-01', '11:00'), kind: 'CLASS' as const, subject: ' excel ', status: 'LATE' as const },
        { sessionId: 's3', date: '2026-12-02', takenAt: at('2026-12-02', '09:00'), kind: 'CLASS' as const, subject: 'Word', status: 'FIELD' as const },
        { sessionId: 's4', date: '2026-12-02', takenAt: at('2026-12-02', '10:00'), kind: 'CLASS' as const, subject: 'Word', status: 'EXCUSED' as const },
    ];

    it('orders sessions by date then by the time taken', () => {
        const sorted = [...entries].sort(compareSessions).map((e) => e.sessionId);
        expect(sorted).toEqual(['s1', 's0', 's2', 's3', 's4']);
    });

    it('groups by day, newest day first, with attended/counted per day', () => {
        const days = groupByDay(entries);
        expect(days.map((d) => d.date)).toEqual(['2026-12-02', '2026-12-01']);
        expect(days[1].sessions.map((s) => s.sessionId)).toEqual(['s1', 's0', 's2']);
        expect(days[1]).toMatchObject({ attended: 2, counted: 3 });
        expect(days[0]).toMatchObject({ attended: 1, counted: 1 });
    });

    it('totals topics case- and space-insensitively, Class before Practice', () => {
        const rows = topicSummary(entries);
        expect(rows.map((r) => [r.kind, r.topic, r.sessions])).toEqual([
            ['CLASS', 'Excel', 2],
            ['CLASS', 'Word', 2],
            ['PRACTICE', 'Practice', 1],
        ]);
        expect(rows[0].tally.percentage).toBe(100);
        expect(rows[2].tally.percentage).toBe(0);
    });

    it('counts a session once in a topic however many students it has', () => {
        const rows = topicSummary([
            { sessionId: 'x', kind: 'CLASS', subject: 'Excel', status: 'PRESENT' },
            { sessionId: 'x', kind: 'CLASS', subject: 'Excel', status: 'ABSENT' },
        ]);
        expect(rows[0].sessions).toBe(1);
        expect(rows[0].tally.counted).toBe(2);
    });

    it('splits Class and Practice', () => {
        const split = kindSplit(entries);
        expect(split.CLASS).toMatchObject({ attended: 3, counted: 3, excused: 1 });
        expect(split.PRACTICE).toMatchObject({ attended: 0, counted: 1 });
    });

    it('totals field trips', () => {
        expect(fieldTotals([{ minutes: 90 }, { minutes: 45 }])).toEqual({ trips: 2, minutes: 135 });
        const by = fieldTotalsByStudent([
            { batchStudentId: 'a', minutes: 30 },
            { batchStudentId: 'a', minutes: 15 },
            { batchStudentId: 'b', minutes: 10 },
        ]);
        expect(by.get('a')).toEqual({ trips: 2, minutes: 45 });
        expect(formatMinutes(135)).toBe('2h 15m');
        expect(formatMinutes(45)).toBe('45m');
    });

    it('labels a session and writes Bangla digits', () => {
        expect(sessionLabel({ kind: 'CLASS', subject: 'Excel', time: '10:30' })).toBe('Class: Excel · 10:30');
        expect(sessionLabel({ kind: 'PRACTICE', subject: '' })).toBe('Practice');
        expect(bnDigits('3/4')).toBe('৩/৪');
    });
});
