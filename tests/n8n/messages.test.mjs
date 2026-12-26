// Runs the live n8n message code (01 new request, 02 request steps, 05 hiring, 11 supplies) on every webhook body
// the database sent during the SQL suite, and checks the WhatsApp/push texts a person would get.
// Usage: node tests/n8n/messages.test.mjs <payloads.json>
import { readFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url).pathname;
const code = (n) => readFileSync(dir + `wf${n}.js`, 'utf8');
const settings = {
  '01': { adminWhatsapp: '201000000000', evolutionInstance: 'afia-test', siteUrl: 'https://qareeb-admin.youssefotefy.cloud', notifyCustomers: true },
  '02': { adminWhatsapp: '201000000000', evolutionInstance: 'afia-test', notifyNurses: true, notifyCustomers: true, whatsappOnOfferSent: true, siteUrl: 'https://qareeb-admin.youssefotefy.cloud' },
  '05': { evolutionInstance: 'afia-test', adminWhatsapp: '201000000000', siteUrl: 'https://qareeb-admin.youssefotefy.cloud', calendarId: 'primary' },
  '11': { adminWhatsapp: '201000000000', evolutionInstance: 'afia-test', siteUrl: 'https://qareeb-admin.youssefotefy.cloud' },
};
const route = (url) => url.includes('new-request') ? '01' : url.includes('hiring') ? '05' : url.includes('supplies') ? '11' : '02';
// events that only matter to n8n's calendar branch, or that are deliberately silent
// started: the family sees it on the tracking page
// supplies_declined: the event right after it says where the order went
// patient_urgent_closed, reading_alert_closed, times_edited: management did it themselves
const silent = new Set(['hiring_booked', 'hiring_rebooked', 'started', 'patient_urgent_closed', 'reading_alert_closed', 'supplies_declined', 'times_edited', 'shift_confirmed']);
const payloads = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let pass = 0; const fails = []; const seen = {};
const bad = /undefined|\bnull\b|NaN|\[object Object\]|Invalid Date/;
for (const { url, body } of payloads) {
  const wf = route(url); const ev = body.event || body.type || 'request.created';
  const cfg = { ...settings[wf], body };
  const $ = () => ({ first: () => ({ json: cfg }), item: { json: cfg }, all: () => [{ json: cfg }] });
  const $input = { first: () => ({ json: { body } }), all: () => [{ json: { body } }] };
  let out;
  try {
    out = new Function('$', '$input', code(wf))($, $input);
    if (wf === '02') out = new Function('$', '$input', code('02-guard'))($, { all: () => out });
  }
  catch (e) { fails.push(`[${wf} ${ev}] crashed: ${e.message}`); continue; }
  seen[wf + ' ' + ev] = (seen[wf + ' ' + ev] || 0) + out.length;
  // a decline while others are still being asked is not management's problem yet
  // money still due after the last visit: balance_due carries the thanks
  const waitsForBalance = ev === 'completed' && Number(body.request?.left) > 0;
  const nobodyKnew = ev === 'supplies_cancelled' && ['needs_pharmacy', 'waiting_family'].includes(body.note);
  if (!out.length && !nobodyKnew && !silent.has(ev) && !waitsForBalance && !(ev === 'nurse_declined' && body.note === 'others_pending')) { fails.push(`[${wf} ${ev}] no message at all`); continue; }
  for (const { json: m } of out) {
    const text = m.text || [m.title, m.body].filter(Boolean).join(' | ');
    const who = `[${wf} ${ev} -> ${m.to || '?'}]`;
    if (!text || !text.trim()) { fails.push(`${who} empty text`); continue; }
    if (bad.test(text)) { fails.push(`${who} broken value in text: ${text.match(bad)[0]} … ${text.slice(0, 120)}`); continue; }
    const abroad = m.to === 'customer' && String(body.customer?.phone || '').startsWith('+');   // booked with a foreign number
    if (m.number !== undefined && !(abroad ? '+' + m.number === body.customer.phone : /^20\d{10}$/.test(String(m.number)))) { fails.push(`${who} bad WhatsApp number ${m.number}`); continue; }
    // an open-shift notice goes to many nurses: never the patient's address or the customer's phone
    if (ev === 'shift_open' && body.patient && ((body.patient.address && text.includes(body.patient.address)) || (body.customer?.phone && text.includes(body.customer.phone)))) { fails.push(`${who} leaks the address/phone to all nurses`); continue; }
    // "transfer to:" must be followed by where to transfer
    if (/(على|ج\)?):\s*\n\s*واكتب في ملاحظة/.test(text)) { fails.push(`${who} says "transfer to:" with no InstaPay/wallet after it`); continue; }
    // the family and the nurse deal only through us: no number of the family's in anything the nurse gets
    if (m.to === 'nurse' && [body.customer?.phone, body.customer?.local_phone].some((x) => x && text.includes(x)) || (m.to === 'nurse' && /(^|[^0-9])01[0125][0-9]{8}/.test(text.replace(/https?:\S+/g, '')))) { fails.push(`${who} gives the nurse a phone number: ${text}`); continue; }
    // a nurse is told their own pay (and what is taken off it), never what the client pays, paid or owes
    if (m.to === 'nurse' && wf === '02' && (/المتبقي|دافع|إجمالي/.test(text)
      || (text.replace(/خصم [\d.,]+ ج من مستحقات/g, '').match(/[\d.,]+(?= ج(?![\u0600-\u06ff]))/g) || []).some((x) => ![body.request?.nurse_amount].some((own) => Number(own) === Number(x.replace(/,/g, '')))))) { fails.push(`${who} shows the nurse an amount that is not their own pay: ${text}`); continue; }
    if (/عربون/.test(text)) { fails.push(`${who} says عربون`); continue; }
    // once cards are on nobody is sent transfer details
    if (body.pay?.card && /إنستاباي|محفظة|صورة التحويل/.test(text)) { fails.push(`${who} asks for a transfer while cards are on`); continue; }
    // a customer never gets the nurse's phone number
    if (m.to === 'customer' && body.nurse?.phone && text.includes(body.nurse.phone)) { fails.push(`${who} gives the nurse's phone to the customer`); continue; }
    // the family hears from a person, not from an automatic message, that the patient is urgent; and the report is promised only when it is there
    if (m.to === 'customer' && /عاجلة/.test(text)) { fails.push(`${who} tells the family the patient is urgent`); continue; }
    if (m.to === 'customer' && ev === 'reading_alert') { fails.push(`${who} sends a reading alert to the family`); continue; }
    if (m.to === 'admin' && wf === '02' && body.customer?.local_phone && body.customer.phone && text.includes(body.customer.phone) && !text.includes(body.customer.local_phone)) { fails.push(`${who} leaves out the contact in Egypt`); continue; }
    if (m.to === 'customer' && ['completed', 'balance_due'].includes(ev) && !!body.request?.family_report !== /تقرير/.test(text)) { fails.push(`${who} report line does not match the report: ${text}`); continue; }
    if (wf === '11') {
      // the trial never reaches a family or a pharmacy, and the pharmacy's link (it opens the address) goes to nobody else
      if (body.trial && m.number !== '201000000000') { fails.push(`${who} a trial message left management`); continue; }
      if (m.to === 'customer' && text.includes('/pharmacy/')) { fails.push(`${who} gives the pharmacy's link to the family`); continue; }
      if (m.to === 'pharmacy' && (text.includes(body.customer.phone) || text.includes(body.customer.name) || text.includes('/t/'))) { fails.push(`${who} gives the family's details to the pharmacy`); continue; }
    }
    pass++;
  }
}
for (const k of Object.keys(seen).sort()) console.log(`  ${k}: ${seen[k]} message(s)`);
fails.forEach((f) => console.log('FAIL ' + f));
console.log(`n8n messages: ${pass} passed, ${fails.length} failed (${payloads.length} events)`);
process.exit(fails.length ? 1 : 0);
