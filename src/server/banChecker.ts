export interface BanCheckResult {
  number: string;
  status: 'BANNED' | 'ACTIVE';
  isBanned: boolean;
  reason?: string;
  violation_code?: string;
  violation_type?: 'Permanent' | 'Temporary' | 'Review Not Requested' | string;
}

export function normalizeBanCheckNumber(input: string): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  const compact = input.trim().replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(compact)) return null;
  let digits = compact.replace(/^\+/, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('03') && digits.length === 11) digits = `92${digits.slice(1)}`;
  if (digits.startsWith('3') && digits.length === 10) digits = `92${digits}`;
  if (!/^\d{10,15}$/.test(digits) || digits.startsWith('0')) return null;
  return digits;
}

const violationTypes: Record<string, string> = {
  '15': 'Permanent',
  '21': 'Temporary',
  '14': 'Banned - Review Not Requested (Violation 14)'
};

export async function checkBanStatus(
  number: string,
  apiKey: string,
  fetcher: typeof fetch = fetch
): Promise<BanCheckResult> {
  if (!apiKey.trim()) throw new Error('Ban checker is not configured');
  const normalized = normalizeBanCheckNumber(number);
  if (!normalized) throw new Error('Invalid phone number');
  const url = new URL('https://ultron.my.id/api/check');
  url.searchParams.set('number', normalized);
  url.searchParams.set('apikey', apiKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetcher(url, { method: 'GET', signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Ban checker API returned HTTP ${response.status}`);
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid API response');
    const envelope = payload as Record<string, unknown>;
    if (typeof envelope.status !== 'string' || envelope.status.toLowerCase() !== 'success') {
      throw new Error('Ban checker API request was not successful');
    }
    if (!envelope.data || typeof envelope.data !== 'object' || Array.isArray(envelope.data)) {
      throw new Error('Invalid API response');
    }
    const data = envelope.data as Record<string, unknown>;
    const status = typeof data.status === 'string' ? data.status.toUpperCase() : '';
    if (data.isBanned === true && status === 'BANNED') {
      const code = typeof data.violation_code === 'string' || typeof data.violation_code === 'number' ? String(data.violation_code) : '';
      return {
        number: normalized, status: 'BANNED', isBanned: true,
        ...(typeof data.reason === 'string' ? { reason: data.reason.slice(0, 240) } : {}),
        ...(code ? { violation_code: code, violation_type: violationTypes[code] || (typeof data.violation_type === 'string' ? data.violation_type.slice(0, 120) : 'Unknown') } : {})
      };
    }
    if (data.isBanned === false && status === 'ACTIVE') {
      return { number: normalized, status: 'ACTIVE', isBanned: false, ...(typeof data.reason === 'string' ? { reason: data.reason.slice(0, 240) } : {}) };
    }
    throw new Error('API returned an invalid or contradictory ban status');
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Ban checker API timed out');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function formatBanCheckReport(result: BanCheckResult): string {
  const lines = [
    '乂 𝑯𝑨𝑿𝑻𝑨𝑵𝑿 𝑩𝑨𝑵 𝑪𝑯𝑬𝑪𝑲𝑬𝑹',
    '',
    '╭━━〔 𝑩𝑨𝑵 𝑹𝑬𝑷𝑶𝑹𝑻 〕━━╮',
    '┃ 👤 Owner: 𝑯𝑨𝑿𝑻𝑨𝑵𝑿',
    `┃ 📱 Number: ${result.number}`,
    `┃ 📊 WhatsApp Status: ${result.status}`,
    `┃ 🛡️ Ban Status: ${result.isBanned ? 'BANNED' : 'NOT BANNED'}`
  ];
  if (result.status === 'BANNED') {
    lines.push(`┃ ⚠️ Reason: ${result.reason || 'Not provided'}`);
    lines.push(`┃ 🔎 Violation Code: ${result.violation_code || 'N/A'}`);
    lines.push(`┃ 📋 Violation Type: ${result.violation_type || 'N/A'}`);
    lines.push('╰━━━━━━━━━━━━━━━━━━╯');
  } else {
    lines.push(`┃ ⚠️ Reason: ${result.reason || 'N/A'}`, '┃ 🔎 Violation Code: N/A', '┃ 📋 Violation Type: N/A', '╰━━━━━━━━━━━━━━━━━━╯');
  }
  return lines.join('\n');
}
