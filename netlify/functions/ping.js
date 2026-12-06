exports.handler = async () => {
  const keys = Object.keys(process.env)
    .filter((k) => /NETLIFY|SITE|BLOB|TOKEN|AWS|LAMBDA/i.test(k))
    .sort();
  const peek = {};
  for (const k of keys) {
    if (/TOKEN|SECRET|KEY/i.test(k)) peek[k] = (process.env[k] || '').length + ' chars';
    else if (/CONTEXT/i.test(k)) peek[k] = (process.env[k] || '').slice(0, 120);
    else peek[k] = String(process.env[k] || '').slice(0, 60);
  }
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys, values: peek }, null, 1)
  };
};