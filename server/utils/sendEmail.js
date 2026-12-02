const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

function sanitizeBrevoMessage(value) {
  if (typeof value !== 'string') return 'Unknown Brevo error';
  return value
    .replace(/[\r\n]+/g, ' ')
    .replace(/\b(?:api[-_ ]?key|password|token)\b[=:]\s*\S+/gi, '[REDACTED]')
    .replace(/https?:\/\/\S+/gi, '[URL_REDACTED]')
    .trim()
    .slice(0, 300) || 'Unknown Brevo error';
}

export async function sendEmail({ to, subject, htmlContent }) {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    throw new Error('Email service is not configured.');
  }

  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  if (!senderEmail) {
    throw new Error('Email sender is not configured.');
  }

  const response = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      sender: {
        name: process.env.BREVO_SENDER_NAME || 'BorrowHub',
        email: senderEmail
      },
      to: [{ email: to }],
      subject,
      htmlContent
    })
  });

  if (!response.ok) {
    let brevoBody = null;
    try {
      const text = await response.text();
      if (text) {
        try {
          brevoBody = JSON.parse(text);
        } catch {
          brevoBody = { message: text };
        }
      }
    } catch {
      brevoBody = null;
    }

    const rawBrevoCode = brevoBody?.code ?? brevoBody?.error_code;
    const brevoCode = rawBrevoCode !== undefined ? String(rawBrevoCode) : 'unknown';
    const brevoMessage = sanitizeBrevoMessage(
      typeof brevoBody?.message === 'string' ? brevoBody.message : 'Non-JSON or unreadable Brevo response'
    );
    console.error('[BorrowHub Email] Brevo request failed:', {
      status: response.status,
      code: brevoCode.slice(0, 100),
      message: brevoMessage
    });
    throw new Error('Unable to send email at this time.');
  }

  return true;
}

export function verificationEmailTemplate({ verifyUrl, name }) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#151e18">
      <h2 style="color:#00261d">Verify your BorrowHub account</h2>
      <p>Hello ${name || 'there'},</p>
      <p>Confirm your email address to list or borrow equipment on BorrowHub.</p>
      <p><a href="${verifyUrl}" style="display:inline-block;background:#006c48;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none">Verify Email</a></p>
      <p>This link expires in 10 minutes.</p>
    </div>
  `;
}

export function resetPasswordEmailTemplate({ resetUrl, name }) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#151e18">
      <h2 style="color:#00261d">Reset your BorrowHub password</h2>
      <p>Hello ${name || 'there'},</p>
      <p>Use the link below to choose a new password.</p>
      <p><a href="${resetUrl}" style="display:inline-block;background:#006c48;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none">Reset Password</a></p>
      <p>This link expires in 2 minutes.</p>
      <p>If you did not request this, you can ignore this email.</p>
    </div>
  `;
}
