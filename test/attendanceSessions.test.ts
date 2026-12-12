import { describe, expect, it } from 'vitest';
import {
    countStatuses,
    createSessionSchema,
    dedupeRecords,
    distinctSubjects,
    isRealDate,
    prefillMarks,
    presenceMoment,
    sessionRuleError,
    updateSessionSchema,
} from '@/lib/attendanceSession';

const base = {
    batchName: 'Batch 1',
    date: '2026-12-12',
    teacherId: 't1',
    teacherPassword: 'secret',
    records: [{ studentId: 's1', status: 'PRESENT' }],
};

describe('POST body', () => {
    it('defaults kind to CLASS and fills empty subject / note', () => {
        const r = createSessionSchema.safeParse(base);
        expect(r.success).toBe(true);
        if (r.success) {
            expect(r.data.kind).toBe('CLASS');
            expect(r.data.subject).toBe('');
            expect(r.data.records[0].note).toBe('');
        }
    });
    it('accepts `password` as an alias of teacherPassword', () => {
        const { teacherPassword, ...rest } = base;
        const r = createSessionSchema.safeParse({ ...rest, password: teacherPassword });
        expect(r.success && r.data.teacherPassword).toBe('secret');
    });
    it('accepts FIELD and PRACTICE', () => {
        const r = createSessionSchema.safeParse({
            ...base,
            kind: 'PRACTICE',
            records: [{ studentId: 's1', status: 'FIELD' }],
        });
        expect(r.success).toBe(true);
    });
    it('rejects an unknown kind, status, a missing password and an empty roster', () => {
        expect(createSessionSchema.safeParse({ ...base, kind: 'LAB' }).success).toBe(false);
        expect(
            createSessionSchema.safeParse({ ...base, records: [{ studentId: 's1', status: 'SICK' }] }).success
        ).toBe(false);
        expect(createSessionSchema.safeParse({ ...base, teacherPassword: '' }).success).toBe(false);
        expect(createSessionSchema.safeParse({ ...base, records: [] }).success).toBe(false);
        expect(createSessionSchema.safeParse(null).success).toBe(false);
    });
});

describe('PUT body', () => {
    it('needs an id and a signature; everything else is optional', () => {
        expect(updateSessionSchema.safeParse({ id: 'x', teacherId: 't', teacherPassword: 'p' }).success).toBe(true);
        expect(updateSessionSchema.safeParse({ teacherId: 't', teacherPassword: 'p' }).success).toBe(false);
        expect(updateSessionSchema.safeParse({ id: 'x', teacherId: 't' }).success).toBe(false);
    });
});

describe('session rules', () => {
    const today = '2026-12-12';
    it('a Class needs a topic, Practice does not', () => {
        expect(sessionRuleError({ date: today, kind: 'CLASS', subject: '  ' }, today)).not.toBeNull();
        expect(sessionRuleError({ date: today, kind: 'CLASS', subject: 'Sales' }, today)).toBeNull();
        expect(sessionRuleError({ date: today, kind: 'PRACTICE', subject: '' }, today)).toBeNull();
    });
    it('takes today and earlier days, never a future day', () => {
        expect(sessionRuleError({ date: '2026-12-11', kind: 'PRACTICE', subject: '' }, today)).toBeNull();
        expect(sessionRuleError({ date: '2026-12-13', kind: 'PRACTICE', subject: '' }, today)).not.toBeNull();
    });
    it('rejects impossible dates', () => {
        expect(isRealDate('2026-02-30')).toBe(false);
        expect(isRealDate('2026-13-01')).toBe(false);
        expect(isRealDate('2024-02-29')).toBe(true);
        expect(sessionRuleError({ date: '2026-02-30', kind: 'PRACTICE', subject: '' }, today)).not.toBeNull();
    });
    it('skips the date check when no date is given (edits)', () => {
        expect(sessionRuleError({ kind: 'PRACTICE', subject: '' }, today)).toBeNull();
    });
});

describe('records', () => {
    it('counts every status, FIELD included', () => {
        const c = countStatuses([
            { status: 'PRESENT' },
            { status: 'PRESENT' },
            { status: 'ABSENT' },
            { status: 'LATE' },
            { status: 'EXCUSED' },
            { status: 'FIELD' },
        ]);
        expect(c).toEqual({ PRESENT: 2, ABSENT: 1, LATE: 1, EXCUSED: 1, FIELD: 1 });
    });
    it('keeps one record per student, the last one sent', () => {
        const r = dedupeRecords([
            { studentId: 'a', status: 'PRESENT' },
            { studentId: 'b', status: 'PRESENT' },
            { studentId: 'a', status: 'LATE' },
        ]);
        expect(r).toHaveLength(2);
        expect(r.find((x) => x.studentId === 'a')?.status).toBe('LATE');
    });
    it('pre-fills PRESENT, or the leave feed status', () => {
        const m = prefillMarks(['a', 'b', 'c'], new Map([['b', 'EXCUSED'], ['c', 'FIELD']] as const));
        expect(m).toEqual({ a: 'PRESENT', b: 'EXCUSED', c: 'FIELD' });
    });
});

describe('suggestions and presence time', () => {
    it('lists distinct topics, newest first, ignoring case and blanks', () => {
        expect(distinctSubjects(['Excel', 'excel ', '', 'Sales', 'Excel'])).toEqual(['Excel', 'Sales']);
        expect(distinctSubjects(['a', 'b', 'c'], 2)).toEqual(['a', 'b']);
    });
    it('asks about now for today, Dhaka midday for a past day', () => {
        const now = new Date('2026-12-12T10:00:00Z');
        expect(presenceMoment('2026-12-12', '2026-12-12', now)).toBe(now);
        expect(presenceMoment('2026-12-10', '2026-12-12', now).toISOString()).toBe('2026-12-10T06:00:00.000Z');
    });
});
