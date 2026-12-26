// The last step before sending: nurses and families deal only through the platform.
// A number the family typed into the address or a note is hidden in everything a nurse gets (links are left alone).
const PHONE = /((\+|00|٠٠)?[2٢][ .-]?)?[0٠]?[1١][ .-]?[0125٠١٢٥]([ .-]?[0-9٠-٩]){8}(?![0-9٠-٩])|\+?[0-9٠-٩]{8,15}/g;
const hide = (t) => String(t || '').split(/(https?:\/\/\S+)/).map((x, i) => (i % 2 ? x : x.replace(PHONE, '[رقم مخفي]'))).join('');
return $input.all().map(({ json: m }) => {
  if (m.to !== 'nurse') return { json: m };
  if (m.channel === 'push') return { json: { ...m, title: hide(m.title), body: hide(m.body) } };
  const rule = m.event === 'admin_confirmed' ? '\n\n🔒 التواصل مع الأسرة من خلال الإدارة بس، وممنوع تبادل الأرقام.' : '';
  return { json: { ...m, text: hide(m.text) + rule } };
});
