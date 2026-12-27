const { getSiteSettings } = require('../helpers/settingsHelper');

const GIOSMS_API_URL = 'https://giosms.com/v2/messages';
const DEFAULT_API_KEY = 'gsk_live_iG8etTFplMNMuODcvJEjkxdH7ENaZWHvs1bKktpp';
const DEFAULT_SENDER_ID = '8809666680300';
const REQUEST_TIMEOUT_MS = 8000;

/**
 * Normalize Bangladeshi phone numbers for GioSMS recipients array.
 */
function normalizeRecipients(to) {
  const list = Array.isArray(to) ? to : [to];
  return list
    .map(num => String(num || '').replace(/[\s\-()]/g, '').trim())
    .filter(Boolean);
}

/**
 * Send SMS via GioSMS v2 API (https://giosms.com/docs/customer).
 */
async function sendGioSms({ to, text, category = 'transactional', idempotencyKey = '', force = false }) {
  try {
    const settings = await getSiteSettings();
    const isEnabled = settings.giosms_enabled !== undefined ? settings.giosms_enabled === '1' : true;

    if (!force && !isEnabled) {
      return { success: false, skipped: true, reason: 'GioSMS master switch is OFF' };
    }

    const apiKey = (settings.giosms_api_key || DEFAULT_API_KEY).trim();
    const sender = (settings.giosms_sender_id || DEFAULT_SENDER_ID).trim();
    const recipients = normalizeRecipients(to);

    if (!apiKey || !sender || recipients.length === 0 || !text) {
      return { success: false, error: 'Missing API Key, Sender ID, recipient, or text' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(GIOSMS_API_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Idempotency-Key': (idempotencyKey || `payasti-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 100),
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          sender,
          messageCategory: category === 'otp' ? 'otp' : 'transactional',
          text: String(text).slice(0, 2000),
          recipients
        }),
        signal: controller.signal
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errMsg = (data && (data.message || data.error)) || `HTTP ${response.status}`;
        console.error('GioSMS API error:', errMsg);
        return { success: false, status: response.status, error: errMsg, data };
      }

      return { success: true, status: response.status, data };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.error('GioSMS send failed:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Send SMS only if GioSMS master switch AND the specific event toggle are enabled.
 * Falls back to giosms_admin_phone when `to` is omitted (e.g. admin alerts).
 */
async function sendEventSms(eventKey, { to, text, category = 'transactional', idempotencyKey = '' }) {
  try {
    const settings = await getSiteSettings();
    const isEnabled = settings.giosms_enabled !== undefined ? settings.giosms_enabled === '1' : true;
    if (!isEnabled) {
      return { success: false, skipped: true, reason: 'Master switch OFF' };
    }

    if (eventKey && settings[eventKey] !== '1') {
      return { success: false, skipped: true, reason: `Event ${eventKey} is OFF` };
    }

    const recipient = to || settings.giosms_admin_phone;
    if (!recipient) {
      return { success: false, skipped: true, reason: 'No recipient phone number' };
    }

    return await sendGioSms({ to: recipient, text, category, idempotencyKey });
  } catch (err) {
    return { success: false, error: err.message };
  }
}

module.exports = {
  sendGioSms,
  sendEventSms,
  DEFAULT_API_KEY,
  DEFAULT_SENDER_ID
};
