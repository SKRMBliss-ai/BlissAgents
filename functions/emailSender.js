const nodemailer = require('nodemailer');

// Minimal markdown -> HTML: **bold**, [text](url), and paragraph breaks.
// Good enough for the simple emails this agent drafts; not a general markdown parser.
const formatMarkdownLinksAndBold = (markdown) => {
  if (!markdown) return '';
  let text = markdown.replace(/\r\n/g, '\n');

  // Fix broken wrapped URLs across newlines ONLY if line ended with url boundary (? or & or = or /)
  text = text.replace(/(https?:\/\/[^\s\n]+[?&=/])\n\s*([a-zA-Z0-9_=&?-]+)/g, '$1$2');

  // Ensure Course: on same line as URL if split across lines
  text = text.replace(/((?:Feelings & Emotion Course|Feelings & Emotions Course|Emotion Course):\s*)\n\s*(https?:\/\/)/gi, '$1$2');

  // Replace links with proper bold titles & embedded markdown links
  text = text
    .replace(/(?:🌟\s*)?(?:About Us\s*\(Twin Souls\)|Twin Souls Portfolio|About Us):\s*https?:\/\/[^\s\n]+/gi,
      '🌟 **About Us (Twin Souls)**: [skrmblissai.in/twinsouls](https://www.skrmblissai.in/twinsouls)')
    .replace(/(?:🎬\s*)?(?:YouTube Channel|YouTube|Our YouTube Channel|Channel):\s*https?:\/\/[^\s\n]+/gi,
      '🎬 **YouTube Channel**: [@SoulfulIntelligenceStudio](https://www.youtube.com/@SoulfulIntelligenceStudio?sub_confirmation=1)')
    .replace(/(?:📱\s*)?(?:MindGym Daily Practice App|MindGym App|MindGym):\s*https?:\/\/[^\s\n]+/gi,
      '📱 **MindGym Daily Practice App**: [skrmblissai.in/mindgym](https://www.skrmblissai.in/mindgym)')
    .replace(/(?:✨\s*)?(?:Feelings & Emotion Course|Feelings & Emotions Course|Emotion Course):\s*https?:\/\/[^\s\n]+/gi,
      '✨ **Feelings & Emotion Course**: [skrmblissai.in/feelingsandemotioncourse](https://www.skrmblissai.in/feelingsandemotioncourse)')
    .replace(/(?:🌐\s*)?(?:Portfolio):\s*https?:\/\/[^\s\n]+/gi,
      '🌐 **Portfolio**: [skrmblissai.in/twinsouls](https://www.skrmblissai.in/twinsouls)')
    .replace(/(?:💬\s*)?(?:WhatsApp):\s*(?:https?:\/\/wa\.me\/\d+|\+91[0-9\s-]+|[0-9]{10})/gi,
      '💬 **WhatsApp**: [+91 82175 81238](https://wa.me/918217581238)');

  // Bold numbered headers and ensure preceding blank line
  text = text.replace(/([^\n])\s*\n\s*(\d+\.\s*(?:[^\w\s]+\s*)?[^:\n]+:)/g, '$1\n\n$2');
  text = text.replace(/^([ \t]*\d+\.\s*(?:[^\w\s]+\s*)?[^:\n]+:)/gm, (match) => {
    const trimmed = match.trim();
    if (trimmed.startsWith('**') && trimmed.endsWith('**')) return match;
    return `**${trimmed}**`;
  });
  text = text.replace(/([^\n])\n\s*(\*{2}\d+\.)/g, '$1\n\n$2');

  // Catch any remaining standalone raw URLs not yet inside markdown links [text](url)
  text = text.replace(/(?<!\[[^\]]*)(?<!\()(https?:\/\/[^\s<)]+)/g, (url) => {
    let label = url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    if (label.includes('youtube.com/@')) {
      label = '@' + label.split('@')[1].split('?')[0];
    } else if (label.length > 35) {
      label = label.slice(0, 32) + '...';
    }
    return `[${label}](${url})`;
  });

  return text;
};

const markdownToHtml = (markdown, prototypeImageUrl = null) => {
  if (!markdown) return '';

  const formatted = formatMarkdownLinksAndBold(markdown);

  const escaped = formatted
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const withLinks = escaped.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" style="color:#c1793a;font-weight:600;text-decoration:underline;">$1</a>');
  const withBold = withLinks.replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#1a1612;font-weight:700;">$1</strong>');

  const blocks = withBold
    .split(/\n\s*\n/)
    .map(block => {
      const trimmed = block.trim();
      if (!trimmed) return '';
      const lines = trimmed.split('\n').filter(Boolean);

      // Check if this block is a numbered item like "1. 💰 ..."
      const isNumberedItem = /^\s*<strong[^>]*>\s*\d+\./i.test(lines[0]);
      if (isNumberedItem) {
        const header = lines[0];
        const bodyLines = lines.slice(1).join('<br>');
        return `<div style="margin:0 0 16px 0;line-height:1.75;font-size:15px;color:#2B2620;"><span style="display:block;margin-bottom:4px;font-size:15.5px;">${header}</span>${bodyLines ? `<span>${bodyLines}</span>` : ''}</div>`;
      }

      const isList = lines.every(l => l.trim().startsWith('- ') || l.trim().startsWith('• '));
      if (isList) {
        const items = lines.map(l => `<li style="margin-bottom:8px;">${l.trim().replace(/^[-•]\s*/, '')}</li>`).join('');
        return `<ul style="margin:0 0 16px 0;padding-left:22px;line-height:1.75;color:#2B2620;">${items}</ul>`;
      }
      return `<p style="margin:0 0 16px 0;line-height:1.75;font-size:15px;color:#2B2620;">${trimmed.replace(/\n/g, '<br>')}</p>`;
    })
    .filter(Boolean);

  if (prototypeImageUrl) {
    const imgHtml = prototypeImageBlock(prototypeImageUrl);
    let insertIdx = blocks.length;
    const signOffIdx = blocks.findIndex(b => /Warm regards|Best regards|Warmly|Shruti &amp; Smriti|Shruti & Smriti/i.test(b));
    if (signOffIdx > 0) {
      const prevBlock = blocks[signOffIdx - 1];
      if (/Would you be open|we'd love to|feel free|let us know|short conversation|brief conversation|\?/i.test(prevBlock)) {
        insertIdx = signOffIdx - 1;
      } else {
        insertIdx = signOffIdx;
      }
    }
    blocks.splice(insertIdx, 0, imgHtml);
  }

  const paragraphs = blocks.join('\n');
  return `<div style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.75; color: #2B2620;">${paragraphs}</div>`;
};

// Matches the branded template used across our other apps (Mind Gym, etc.) —
// a cream card with a small uppercase header badge and the same rich footer
// used on Mind Gym's own outreach emails (photo banner + quote, three QR
// codes, WhatsApp, YouTube), so cold outreach reads as coming from the same
// studio. Image URLs are the same public Firebase Storage assets AwakenedPath
// already uses — shared across projects, not duplicated.
const EMAIL_HEADER_BADGE = 'DIGITAL OFFERINGS BY SOULFUL INTELLIGENCE STUDIO';

// A single flat, pre-composited image (crop, dimming, and the quote text all
// baked in at build time — see functions' scratch banner-build script) rather
// than a plain photo layered with CSS crop/overlay/filter tricks. Those tricks
// rendered fine in Gmail's preview but "new Outlook" strips position:absolute
// and overflow:hidden from email HTML as an anti-abuse measure, which broke
// both the crop and the text overlay there. A plain <img> has no such
// failure mode — it renders identically everywhere.
const signatureBanner = () => `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" width="100%" style="max-width:560px;margin:0 auto 20px;">
      <tr>
        <td style="border-radius:12px;border:1px solid rgba(193,121,58,0.3);overflow:hidden;">
          <a href="https://www.youtube.com/@SoulfulIntelligenceStudio?sub_confirmation=1" target="_blank" style="text-decoration:none;">
            <img src="https://firebasestorage.googleapis.com/v0/b/bliss-agents-outreach.firebasestorage.app/o/email-assets%2Fsignature-banner.png?alt=media&amp;token=74f9195a-d929-49c1-8610-a98664d98091" alt="Shruti &amp; Smriti — Take what you need. Give what you can. Everything here is offered pay-what-you-feel. — The Soulful Intelligence promise" width="560" style="display:block;width:100%;max-width:560px;height:auto;border-radius:12px;" />
          </a>
        </td>
      </tr>
    </table>`;

const qrCodesBanner = () => `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 auto 20px;max-width:520px;">
      <tr>
        <td align="center" width="33%" style="padding:0 6px;vertical-align:top;">
          <a href="https://www.skrmblissai.in/tiny-kids-transformations" target="_blank" style="text-decoration:none;">
            <img src="https://firebasestorage.googleapis.com/v0/b/awakened-path-2026.firebasestorage.app/o/Marketting%2FKidsDiaryCourseQR.png?alt=media" alt="Emotion &amp; Feeling Course for Kids QR" width="80" height="80" style="display:block;margin:0 auto 8px;border-radius:12px;border:1px solid rgba(193,121,58,0.3);" />
            <span style="font-size:9px;font-weight:bold;color:#2B2620;text-transform:uppercase;letter-spacing:1px;display:block;">Emotion &amp; Feeling<br/>Course for Kids</span>
          </a>
        </td>
        <td align="center" width="33%" style="padding:0 6px;vertical-align:top;">
          <a href="https://www.skrmblissai.in/mindgym" target="_blank" style="text-decoration:none;">
            <img src="https://firebasestorage.googleapis.com/v0/b/awakened-path-2026.firebasestorage.app/o/EmotionAndFeelingsCourse%2FMindGym.png?alt=media" alt="Mind Gym QR" width="80" height="80" style="display:block;margin:0 auto 8px;border-radius:12px;border:1px solid rgba(193,121,58,0.3);" />
            <span style="font-size:9px;font-weight:bold;color:#2B2620;text-transform:uppercase;letter-spacing:1px;display:block;">Mind Gym<br/>App</span>
          </a>
        </td>
        <td align="center" width="33%" style="padding:0 6px;vertical-align:top;">
          <a href="https://www.skrmblissai.in/feelingsandemotioncourse" target="_blank" style="text-decoration:none;">
            <img src="https://firebasestorage.googleapis.com/v0/b/awakened-path-2026.firebasestorage.app/o/EmotionAndFeelingsCourse%2Ffeelingsandemotioncourse.png?alt=media" alt="Feelings Course QR" width="80" height="80" style="display:block;margin:0 auto 8px;border-radius:12px;border:1px solid rgba(193,121,58,0.3);" />
            <span style="font-size:9px;font-weight:bold;color:#2B2620;text-transform:uppercase;letter-spacing:1px;display:block;">Feelings<br/>Course</span>
          </a>
        </td>
      </tr>
    </table>`;

// A one-off visual mockup of the idea being pitched (e.g. "[Business] Mind
// Gym" app screen), attached per-prospect from the outreach UI — optional,
// so most emails render with no gap here at all.
const prototypeImageBlock = (url) => url ? `
    <div style="margin:20px 0;text-align:center;">
      <img src="${url}" alt="A look at what we had in mind" width="340" style="display:block;width:100%;max-width:500px;height:auto;margin:0 auto;border-radius:12px;border:1px solid #e3d2b3;box-shadow:0 4px 16px rgba(0,0,0,0.06);" />
    </div>` : '';

const wrapInBrandedTemplate = (bodyHtml) => `
<div style="background:#f5ead9;padding:24px 12px;font-family:Georgia,'Times New Roman',serif;">
  <div style="max-width:560px;margin:0 auto;background:#faf1e2;border:1px solid #e3d2b3;border-radius:16px;padding:32px;">
    <div style="text-align:center;margin-bottom:20px;">
      <a href="https://www.youtube.com/@SoulfulIntelligenceStudio?sub_confirmation=1" target="_blank" style="text-decoration:none;">
        <img src="https://firebasestorage.googleapis.com/v0/b/awakened-path-2026.firebasestorage.app/o/Dashboard%2FImages%2FSILogoLight.png?alt=media" alt="Soulful Intelligence Studio" width="64" height="64" style="display:block;width:64px;height:64px;margin:0 auto 10px;border-radius:50%;" />
        <span style="display:inline-block;background:#f3ddb9;color:#c1793a;font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;padding:4px 12px;border-radius:999px;">${EMAIL_HEADER_BADGE}</span>
      </a>
    </div>
    ${bodyHtml}
    <div style="margin-top:28px;padding-top:16px;border-top:1px solid #e3d2b3;text-align:center;">
      ${signatureBanner()}
      ${qrCodesBanner()}
      <p style="font-size:10px;color:rgba(43,38,32,0.65);margin:0;line-height:1.8;font-family:Arial,sans-serif;">
        <a href="https://www.skrmblissai.in" style="color:#c1793a;text-decoration:none;">www.skrmblissai.in</a> &nbsp;&middot;&nbsp;
        <a href="https://wa.me/918217581238" style="color:#c1793a;text-decoration:none;">WhatsApp: +91 82175 81238</a>
      </p>
      <p style="font-size:10px;color:rgba(43,38,32,0.65);margin:8px 0 0;line-height:1.8;font-family:Arial,sans-serif;">
        By <a href="https://www.skrmblissai.in/twinsouls" style="color:#c1793a;text-decoration:none;">Twin Souls</a> &nbsp;&middot;&nbsp;
        <a href="https://www.youtube.com/@SoulfulIntelligenceStudio?sub_confirmation=1" style="color:#c1793a;text-decoration:underline;font-weight:bold;">Soulful Intelligence Studio</a>
      </p>
    </div>
  </div>
</div>
`;

// .trim() here is deliberate, not defensive filler — a Firebase secret set via a
// piped echo/printf can pick up a trailing newline, which turns SMTP AUTH into a
// silent, misleading 535 failure that looks identical to a wrong password.
const getTransporter = () => nodemailer.createTransport({
  host: 'smtpout.secureserver.net',
  port: 465,
  secure: true,
  auth: {
    user: (process.env.EMAIL_USER || '').trim(),
    pass: (process.env.EMAIL_PASS || '').trim(),
  },
  tls: { rejectUnauthorized: false },
});

const sendEmail = async ({ to, subject, body, fromName, trackingUrl, prototypeImageUrl }) => {
  const transporter = getTransporter();
  await transporter.verify();

  const fromAddress = (process.env.EMAIL_USER || '').trim();
  const templated = wrapInBrandedTemplate(markdownToHtml(body, prototypeImageUrl));
  const html = trackingUrl ? templated + trackingPixelTag(trackingUrl) : templated;

  const mailOptions = {
    from: fromName ? `"${fromName}" <${fromAddress}>` : fromAddress,
    to,
    cc: 'connect@skrmblissai.in',
    bcc: 'smriti.duggal@gmail.com',
    subject,
    html,
    text: formatMarkdownLinksAndBold(body),
  };

  if (prototypeImageUrl && typeof prototypeImageUrl === 'string' && prototypeImageUrl.trim()) {
    // data: URIs can't use `path:` — nodemailer requires `content:` + `encoding: 'base64'`
    // for inline base64 images. Regular URLs can use `path:` directly.
    const dataUriMatch = prototypeImageUrl.trim().match(/^data:([^;]+);base64,(.+)$/s);
    if (dataUriMatch) {
      mailOptions.attachments = [{
        filename: 'prototype-preview.png',
        content: dataUriMatch[2],
        encoding: 'base64',
        contentType: dataUriMatch[1] || 'image/png',
      }];
    } else {
      mailOptions.attachments = [{
        filename: 'prototype-preview.png',
        path: prototypeImageUrl.trim(),
      }];
    }
  }

  const info = await transporter.sendMail(mailOptions);
  console.log('[sendEmail] envelope:', JSON.stringify(info.envelope), 'accepted:', JSON.stringify(info.accepted), 'rejected:', JSON.stringify(info.rejected), 'response:', info.response);
};

// 1x1 transparent GIF, served by the open-tracking endpoint.
const TRACKING_PIXEL_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

const trackingPixelTag = (trackingUrl) =>
  `<img src="${trackingUrl}" width="1" height="1" style="display:none" alt="" />`;

module.exports = { formatMarkdownLinksAndBold, sendEmail, markdownToHtml, wrapInBrandedTemplate, TRACKING_PIXEL_GIF, trackingPixelTag };

