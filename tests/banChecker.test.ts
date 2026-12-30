import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkBanStatus,
  formatBanCheckReport,
  normalizeBanCheckNumber
} from '../src/server/banChecker.js';

test('normalizes Pakistan local and international phone formats', () => {
  assert.equal(normalizeBanCheckNumber('0300-1234567'), '923001234567');
  assert.equal(normalizeBanCheckNumber('+92 300 1234567'), '923001234567');
  assert.equal(normalizeBanCheckNumber('00923001234567'), '923001234567');
  assert.equal(normalizeBanCheckNumber('12345'), null);
  assert.equal(normalizeBanCheckNumber('03ABC1234567'), null);
});

test('parses the supplied ACTIVE and BANNED API examples', async () => {
  const active = await checkBanStatus('923287573267', 'test-secret', async () =>
    new Response(JSON.stringify({
      owner: 'SILENT TECH',
      status: 'success',
      plan: 'FREE 🥉',
      bot_partner: 'SILENT MD (pakidev.com)',
      data: {
        owner: 'SILENT TECH',
        number: '923287573267',
        status: 'ACTIVE',
        isBanned: false,
        reason: 'incorrect',
        violation_code: null,
        violation_type: null,
        partner: 'SILENT MD (pakidev.com)'
      }
    }), { status: 200 })
  );
  assert.equal(active.status, 'ACTIVE');
  assert.equal(active.isBanned, false);
  assert.equal(active.reason, 'incorrect');
  const activeReport = formatBanCheckReport(active);
  assert.match(activeReport, /Owner: 𝑯𝑨𝑿𝑻𝑨𝑵𝑿/);
  assert.match(activeReport, /WhatsApp Status  •  ACTIVE/);
  assert.ok(!activeReport.includes('╭━━'));
  assert.ok(!activeReport.includes('┃'));
  assert.doesNotMatch(activeReport, /SILENT TECH|FREE|SILENT MD/);

  const banned = await checkBanStatus('923294288735', 'test-secret', async () =>
    new Response(JSON.stringify({
      owner: 'SILENT TECH',
      status: 'success',
      plan: 'FREE 🥉',
      bot_partner: 'SILENT MD (pakidev.com)',
      data: {
        owner: 'SILENT TECH',
        number: '923294288735',
        status: 'BANNED',
        isBanned: true,
        reason: 'blocked',
        violation_code: '14',
        violation_type: 'Banned - Review Not Requested (Violation 14)',
        partner: 'SILENT MD (pakidev.com)'
      }
    }), { status: 200 })
  );
  assert.equal(banned.status, 'BANNED');
  assert.equal(banned.violation_code, '14');
  assert.equal(banned.violation_type, 'Banned - Review Not Requested (Violation 14)');
  assert.match(formatBanCheckReport(banned), /WhatsApp Status  •  BANNED/);
  assert.ok(!formatBanCheckReport(banned).includes('╭━━'));
});

test('returns only a validated ACTIVE verdict', async () => {
  const result = await checkBanStatus('03001234567', 'test-secret', async () =>
    new Response(JSON.stringify({ status: 'success', data: { status: 'ACTIVE', isBanned: false, reason: 'incorrect', violation_code: null, violation_type: null } }), { status: 200 })
  );
  assert.deepEqual(result, { number: '923001234567', status: 'ACTIVE', isBanned: false, reason: 'incorrect' });
  assert.match(formatBanCheckReport(result), /WhatsApp Status  •  ACTIVE/);
});

test('maps documented violation codes for a BANNED verdict', async () => {
  const result = await checkBanStatus('923001234567', 'test-secret', async () =>
    new Response(JSON.stringify({ status: 'success', data: {
      status: 'BANNED',
      isBanned: true,
      reason: 'Policy violation',
      violation_code: 15,
      violation_type: 'untrusted server value'
    } }), { status: 200 })
  );
  assert.equal(result.status, 'BANNED');
  assert.equal(result.violation_code, '15');
  assert.equal(result.violation_type, 'Permanent');
  assert.equal(result.reason, 'Policy violation');
});

test('rejects contradictory, incomplete, and malformed API responses', async () => {
  const cases = [
    { status: 'success', data: { status: 'ACTIVE', isBanned: true } },
    { status: 'success', data: { status: 'BANNED', isBanned: false } },
    { status: 'success', data: { status: 'UNKNOWN', isBanned: false } },
    { status: 'success' },
    null
  ];
  for (const payload of cases) {
    await assert.rejects(
      checkBanStatus('923001234567', 'test-secret', async () =>
        new Response(JSON.stringify(payload), { status: 200 })
      ),
      /invalid|contradictory|not successful/i
    );
  }
  await assert.rejects(
    checkBanStatus('923001234567', 'test-secret', async () =>
      new Response('{not-json', { status: 200 })
    )
  );
});

test('handles HTTP failures, missing configuration, and invalid input safely', async () => {
  await assert.rejects(
    checkBanStatus('923001234567', 'test-secret', async () =>
      new Response('{}', { status: 503 })
    ),
    /HTTP 503/
  );
  await assert.rejects(checkBanStatus('923001234567', ' ', async () => {
    throw new Error('fetch should not be called');
  }), /not configured/);
  await assert.rejects(checkBanStatus('invalid', 'test-secret'), /Invalid phone number/);
});

test('does not include the API key in the request result or formatted report', async () => {
  const secret = 'never-print-this-key';
  let requestedUrl = '';
  const result = await checkBanStatus('923001234567', secret, async input => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ status: 'success', data: { status: 'ACTIVE', isBanned: false, reason: 'incorrect' } }), { status: 200 });
  });
  assert.ok(requestedUrl.includes(encodeURIComponent(secret)));
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.ok(!formatBanCheckReport(result).includes(secret));
});
