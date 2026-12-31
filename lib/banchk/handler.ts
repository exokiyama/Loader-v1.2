import { isBanchkCommand } from './cases.js';

export async function handleBanCheckCommand(c: any): Promise<boolean> {
  if (!isBanchkCommand(c.cmd)) {
    return false;
  }

  // Command se number nikaal kar standard format mein convert karein.
  const rawNumber = c.args.slice(1).join('').trim();
  const number = c.normalizeBanCheckNumber(rawNumber);

  if (!number) {
    await c.reply(
      '乂 𝑯𝑨𝑿𝑻𝑨𝑵𝑿 𝑩𝑨𝑵 𝑪𝑯𝑬𝑪𝑲𝑬𝑹\n' +
      'Usage: %banchk <number>\n' +
      'Example: %banchk 923001234567'
    );
    return true;
  }

  const apiKey = c.env.ULTRON_API_KEY?.trim();

  if (!apiKey) {
    await c.reply(
      '⚠️ Ban checker is not configured. Set ULTRON_API_KEY on the server.'
    );
    return true;
  }

  let report: string;

  try {
    const result = await c.checkBanStatus(number, apiKey);
    report = c.formatBanCheckReport(result);
  } catch (error) {
    const errorMessage =
      error instanceof Error &&
      /timed out|HTTP \\d{3}|invalid|contradictory|not configured/i.test(error.message)
        ? error.message
        : 'The Ban Checker API is temporarily unavailable';

    await c.reply(
      `⚠️ Ban check failed: ${errorMessage}. Please try again later.`
    );
    return true;
  }

  // Branding image ke sath report bhejein; image fail ho to text fallback use karein.
  const imagePath = c.path.resolve(
    c.process.cwd(),
    'public/assets/branding/anos-ban-checker.png'
  );

  try {
    const imageBuffer = c.fs.readFileSync(imagePath);

    if (!imageBuffer.length) {
      throw new Error('Empty Ban Checker artwork');
    }

    await c.sendSafe(
      c.chatJid,
      {
        image: imageBuffer,
        caption: report.slice(0, 1024)
      },
      { quoted: c.msg }
    );
  } catch {
    await c.reply(report);
  }

  return true;
}
