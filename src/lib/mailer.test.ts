import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: send }) } }));

import { fromAddress, htmlToPlainText, renderEmail, sendMail } from './mailer';

beforeEach(() => {
    send.mockReset();
    vi.stubEnv('SMTP_USER', 'portal@gmail.com');
    vi.stubEnv('SMTP_PASS', 'x');
});
afterEach(() => vi.unstubAllEnvs());

describe('fromAddress', () => {
    it.each(['smtp.gmail.com', ''])('uses the Gmail account when SMTP_HOST is "%s"', (host) => {
        vi.stubEnv('SMTP_HOST', host);
        vi.stubEnv('SMTP_FROM', 'ASM Portal <noreply@other.example>');
        expect(fromAddress('Sales')).toBe('"Sales" <portal@gmail.com>');
    });

    it('keeps SMTP_FROM on another mail server', () => {
        vi.stubEnv('SMTP_HOST', 'mail.other.example');
        vi.stubEnv('SMTP_FROM', 'ASM Portal <noreply@other.example>');
        expect(fromAddress('Sales')).toBe('ASM Portal <noreply@other.example>');
    });
});

describe('plain-text copy', () => {
    it('keeps text, entities and button links', () => {
        const text = htmlToPlainText(renderEmail({
            courseName: 'Sales & Marketing',
            heading: 'নোটিশ',
            bodyHtml: '<p>এক<br>দুই</p>',
            ctaLabel: 'Open',
            ctaUrl: 'https://a.example/x?y=1',
        }));
        expect(text).toContain('নোটিশ\n\nএক\nদুই');
        expect(text).toContain('Open: https://a.example/x?y=1');
        expect(text).toContain('Sales & Marketing');
        expect(text).not.toMatch(/<[a-z]/i);
    });

    it('prints a link once when its label is the address', () => {
        expect(htmlToPlainText('<a href="https://a.example">https://a.example</a>')).toBe('https://a.example');
    });

    it('is attached to every mail sent', async () => {
        await sendMail({ courseName: 'Sales', subject: 's', html: '<p>hi</p>', to: ['a@b.example'] });
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ html: '<p>hi</p>', text: 'hi' }));
    });
});
